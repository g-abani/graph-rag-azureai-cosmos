import CosmosGraphClient from '../graph/cosmos-client.js';
import { OpenAIClient, AzureKeyCredential } from '@azure/openai';
import { config } from '../config/index.js';
import chalk from 'chalk';

class GraphRAG {
  constructor() {
    this.graphClient = null;
    this.useMockClient = false;
    this.openaiClient = new OpenAIClient(
      config.azure.openai.endpoint,
      new AzureKeyCredential(config.azure.openai.apiKey)
    );
  }

  async initializeGraphClient() {
    if (this.graphClient) return;
    
    // Connect directly to Cosmos DB (no fallback)
    this.graphClient = new CosmosGraphClient();
    await this.graphClient.connect();
    this.useMockClient = false;
    console.log(chalk.green('✓ Using Cosmos DB Gremlin API'));
  }

  async query(userQuery, options = {}) {
    const {
      maxHops = 2,
      maxEntities = 10,
      maxChunks = 5,
      includeRelatedEntities = true,
      expansionStrategy = 'adaptive', // 'breadth', 'depth', 'adaptive'
      generateSummary = true
    } = options;

    try {
      console.log(chalk.blue(`🔍 GraphRAG query: "${userQuery}"`));
      
      await this.initializeGraphClient();

      // Step 1: Extract entities from the query
      const queryEntities = await this.extractQueryEntities(userQuery);
      console.log(chalk.gray(`Found ${queryEntities.length} entities in query`));

      // Step 2: Find relevant graph nodes and expand context
      const graphContext = await this.expandGraphContext(
        queryEntities, 
        { maxHops, maxEntities, expansionStrategy }
      );

      // Step 3: Retrieve relevant text chunks
      const textChunks = await this.retrieveRelevantChunks(
        userQuery, 
        graphContext.entities, 
        maxChunks
      );

      // Step 4: Generate comprehensive answer
      const answer = await this.generateGraphRAGAnswer(
        userQuery,
        graphContext,
        textChunks,
        { generateSummary }
      );

      console.log(chalk.green('✓ GraphRAG query completed'));

      return {
        query: userQuery,
        answer: answer.response,
        graphContext,
        textChunks,
        queryEntities,
        metadata: {
          entitiesFound: queryEntities.length,
          graphNodesExpanded: graphContext.entities.length,
          relationshipsTraversed: graphContext.relationships.length,
          chunksRetrieved: textChunks.length,
          strategy: expansionStrategy
        }
      };

    } catch (error) {
      console.error(chalk.red('Error in GraphRAG query:'), error);
      throw error;
    } finally {
      if (this.graphClient) {
        await this.graphClient.disconnect();
      }
    }
  }

  async extractQueryEntities(query) {
    try {
      const prompt = `Extract key entities from this query that would be useful for knowledge graph traversal.
Focus on specific nouns, proper names, technical terms, and concepts.

Query: "${query}"

Return as JSON array: [{"text": "entity", "type": "ENTITY_TYPE", "relevance": 0.9}]
Types: PERSON, ORG, LOCATION, TECH, CONCEPT, DATE`;

      const response = await this.openaiClient.getChatCompletions(
        config.azure.openai.deploymentName,
        [{ role: 'user', content: prompt }],
        { temperature: 0.1, maxTokens: 500 }
      );

      const content = response.choices[0].message.content;
      const jsonMatch = content.match(/\[.*\]/s);
      
      if (jsonMatch) {
        const entities = JSON.parse(jsonMatch[0]);
        return entities.sort((a, b) => (b.relevance || 0) - (a.relevance || 0));
      }
      
      return [];
    } catch (error) {
      console.error(chalk.yellow('Warning: Failed to extract query entities'), error);
      return [];
    }
  }

  async expandGraphContext(queryEntities, options = {}) {
    const { maxHops, maxEntities, expansionStrategy } = options;
    const expandedEntities = new Map();
    const relationships = [];
    const documents = new Set();

    for (const queryEntity of queryEntities) {
      try {
        // Find matching entities in the graph
        const matchingEntities = await this.findMatchingEntities(queryEntity.text);
        
        for (const entity of matchingEntities) {
          if (expandedEntities.size >= maxEntities) break;
          
          expandedEntities.set(entity.id, {
            ...entity,
            queryRelevance: queryEntity.relevance || 0.5,
            hops: 0
          });

          // Expand based on strategy
          if (expansionStrategy === 'breadth' || expansionStrategy === 'adaptive') {
            await this.expandBreadthFirst(entity, expandedEntities, relationships, documents, maxHops, maxEntities);
          } else if (expansionStrategy === 'depth') {
            await this.expandDepthFirst(entity, expandedEntities, relationships, documents, maxHops, maxEntities);
          }
        }
      } catch (error) {
        console.error(chalk.yellow(`Warning: Failed to expand entity ${queryEntity.text}`), error);
      }
    }

    return {
      entities: Array.from(expandedEntities.values()),
      relationships,
      documents: Array.from(documents)
    };
  }

  async findMatchingEntities(entityText) {
    try {
      // Use the simplified client's method
      const relatedEntities = await this.graphClient.findRelatedEntities(entityText, 1);
      
      if (relatedEntities.length > 0) {
        return relatedEntities;
      }

      // Try finding entities by type if it's a tech term
      if (entityText.toLowerCase().includes('editor') || entityText.toLowerCase().includes('universal')) {
        const techEntities = await this.graphClient.findEntitiesByType('TECH');
        const matches = techEntities.filter(entity => {
          const entityTextLower = entity.text.toLowerCase();
          const queryTextLower = entityText.toLowerCase();
          return entityTextLower.includes(queryTextLower) || queryTextLower.includes(entityTextLower);
        }).slice(0, 5);
        
        return matches;
      }

      return [];
    } catch (error) {
      console.error(chalk.yellow(`Warning: Error finding matching entities for ${entityText}`), error);
      return [];
    }
  }

  parseEntityVertex(vertex) {
    return {
      id: vertex.id[0],
      text: vertex.text[0],
      type: vertex.type[0],
      confidence: vertex.confidence[0] || 0.5
    };
  }

  async expandBreadthFirst(startEntity, expandedEntities, relationships, documents, maxHops, maxEntities) {
    const queue = [{ entity: startEntity, hop: 0 }];
    const visited = new Set([startEntity.id]);

    while (queue.length > 0 && expandedEntities.size < maxEntities) {
      const { entity, hop } = queue.shift();
      
      if (hop >= maxHops) continue;

      try {
        // Get related entities using the simplified client
        const relatedEntities = await this.graphClient.findRelatedEntities(entity.text, 1);
        const relatedData = relatedEntities.map(relEntity => ({
          entity: relEntity,
          rel: {
            source: entity.id,
            target: relEntity.id,
            type: 'RELATED_TO',
            confidence: 0.7
          }
        }));

        for (const data of relatedData) {
          // Simplified client format
          const relatedEntity = data.entity;
          const relationship = data.rel;

          if (!visited.has(relatedEntity.id)) {
            visited.add(relatedEntity.id);
            expandedEntities.set(relatedEntity.id, {
              ...relatedEntity,
              hops: hop + 1
            });
            
            queue.push({ entity: relatedEntity, hop: hop + 1 });
          }

          relationships.push(relationship);
        }

        // Get documents that mention this entity
        const entityDocuments = await this.graphClient.getDocumentContext(entity.text, 2);
        entityDocuments.forEach(doc => documents.add(doc.id));

      } catch (error) {
        console.error(chalk.yellow(`Warning: Error expanding entity ${entity.text}`), error);
      }
    }
  }

  async expandDepthFirst(startEntity, expandedEntities, relationships, documents, maxHops, maxEntities) {
    const stack = [{ entity: startEntity, hop: 0 }];
    const visited = new Set([startEntity.id]);

    while (stack.length > 0 && expandedEntities.size < maxEntities) {
      const { entity, hop } = stack.pop();
      
      if (hop >= maxHops) continue;

      try {
        // Get related entities using the simplified client
        const relatedEntities = await this.graphClient.findRelatedEntities(entity.text, 1);
        const relatedData = relatedEntities.map(relEntity => ({
          entity: relEntity,
          rel: {
            source: entity.id,
            target: relEntity.id,
            type: 'RELATED_TO',
            confidence: 0.7
          }
        }));

        for (const data of relatedData) {
          // Simplified client format
          const relatedEntity = data.entity;
          const relationship = data.rel;

          if (!visited.has(relatedEntity.id)) {
            visited.add(relatedEntity.id);
            expandedEntities.set(relatedEntity.id, {
              ...relatedEntity,
              hops: hop + 1
            });
            
            stack.push({ entity: relatedEntity, hop: hop + 1 });
          }

          relationships.push(relationship);
        }

        const entityDocuments = await this.graphClient.getDocumentContext(entity.text, 2);
        entityDocuments.forEach(doc => documents.add(doc.id));

      } catch (error) {
        console.error(chalk.yellow(`Warning: Error expanding entity ${entity.text}`), error);
      }
    }
  }

  async retrieveRelevantChunks(query, entities, maxChunks) {
    try {
      // Generate query embedding
      const embeddingResponse = await this.openaiClient.getEmbeddings(
        config.azure.openai.embeddingDeployment,
        [query]
      );
      const queryEmbedding = embeddingResponse.data[0].embedding;

      // Find similar chunks using the graph client
      const similarChunks = await this.graphClient.findSimilarChunks(queryEmbedding, maxChunks * 2);

      // Also get chunks from documents that mention the entities
      const entityChunks = [];
      for (const entity of entities.slice(0, 5)) {
        try {
          const documents = await this.graphClient.getDocumentContext(entity.text, 2);
          for (const doc of documents) {
            // Use simplified client - no chunks available in current implementation
            const docChunks = [];

            entityChunks.push(...docChunks.map(chunk => ({
              id: chunk.id,
              text: chunk.text,
              entityRelevant: true,
              relatedEntity: entity.text
            })));
          }
        } catch (error) {
          console.error(chalk.yellow(`Warning: Error getting chunks for entity ${entity.text}`), error);
        }
      }

      // Combine and deduplicate chunks
      const allChunks = [...similarChunks, ...entityChunks];
      const uniqueChunks = new Map();
      
      allChunks.forEach(chunk => {
        if (!uniqueChunks.has(chunk.id)) {
          uniqueChunks.set(chunk.id, chunk);
        }
      });

      // Sort by relevance and limit
      const sortedChunks = Array.from(uniqueChunks.values())
        .sort((a, b) => {
          const aScore = (a.similarity || 0) + (a.entityRelevant ? 0.2 : 0);
          const bScore = (b.similarity || 0) + (b.entityRelevant ? 0.2 : 0);
          return bScore - aScore;
        })
        .slice(0, maxChunks);

      return sortedChunks;

    } catch (error) {
      console.error(chalk.red('Error retrieving relevant chunks:'), error);
      return [];
    }
  }

  async generateGraphRAGAnswer(query, graphContext, textChunks, options = {}) {
    const { generateSummary } = options;

    try {
      // Prepare context from graph and chunks
      const entityContext = graphContext.entities
        .slice(0, 10)
        .map(entity => `${entity.text} (${entity.type})`)
        .join(', ');

      const relationshipContext = graphContext.relationships
        .slice(0, 15)
        .map(rel => `${rel.source} ${rel.type} ${rel.target}`)
        .join('; ');

      const textContext = textChunks
        .slice(0, 5)
        .map((chunk, index) => `[${index + 1}] ${chunk.text}`)
        .join('\n\n');

      const prompt = `You are a GraphRAG system that uses knowledge graph traversal and text retrieval to answer questions.

Question: ${query}

Knowledge Graph Context:
Entities: ${entityContext}
Relationships: ${relationshipContext}

Retrieved Text Chunks:
${textContext}

Instructions:
1. Use the knowledge graph to understand entity relationships and connections
2. Leverage the text chunks for detailed information
3. Provide a comprehensive answer that combines graph-based insights with textual evidence
4. Cite sources using [1], [2], etc. format for text chunks
5. Mention relevant entity relationships that support your answer
${generateSummary ? '6. Include a brief summary of key insights from the knowledge graph' : ''}

Answer:`;

      const response = await this.openaiClient.getChatCompletions(
        config.azure.openai.deploymentName,
        [{ role: 'user', content: prompt }],
        {
          temperature: 0.3,
          maxTokens: 1500
        }
      );

      return {
        response: response.choices[0].message.content,
        sources: textChunks.slice(0, 5),
        graphInsights: {
          entities: graphContext.entities.length,
          relationships: graphContext.relationships.length,
          documents: graphContext.documents.length
        }
      };

    } catch (error) {
      console.error(chalk.red('Error generating GraphRAG answer:'), error);
      throw error;
    }
  }

  async explainReasoning(query, result) {
    const reasoning = {
      query,
      strategy: result.metadata.strategy,
      steps: [
        {
          step: 1,
          description: 'Entity Extraction',
          details: `Extracted ${result.queryEntities.length} entities from the query`,
          entities: result.queryEntities.map(e => e.text)
        },
        {
          step: 2,
          description: 'Graph Traversal',
          details: `Expanded to ${result.graphContext.entities.length} entities across ${result.metadata.strategy} traversal`,
          expansion: `Found ${result.graphContext.relationships.length} relationships`
        },
        {
          step: 3,
          description: 'Text Retrieval',
          details: `Retrieved ${result.textChunks.length} relevant text chunks`,
          sources: result.textChunks.map(chunk => chunk.id)
        },
        {
          step: 4,
          description: 'Answer Generation',
          details: 'Combined graph context with textual evidence to generate comprehensive answer'
        }
      ]
    };

    return reasoning;
  }
}

export default GraphRAG;
