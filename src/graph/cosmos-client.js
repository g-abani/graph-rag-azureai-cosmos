// Import WebSocket override FIRST to fix compatibility issues
import '../utils/websocket-override.js';

import gremlin from 'gremlin';
import { config } from '../config/index.js';
import chalk from 'chalk';

const DriverRemoteConnection = gremlin.driver.DriverRemoteConnection;
const AnonymousTraversalSource = gremlin.process.AnonymousTraversalSource;
const PlainTextSaslAuthenticator = gremlin.driver.auth.PlainTextSaslAuthenticator;
const Client = gremlin.driver.Client;

class CosmosGraphClient {
  constructor() {
    this.connection = null;
    this.client = null;
    this.g = null;
  }

  async connect() {
    try {
      // Parse the endpoint URL to extract components
      const endpointUrl = new URL(config.azure.cosmos.endpoint);
      const host = endpointUrl.hostname;
      const port = endpointUrl.port || 443;
      
      // Create authenticator for Azure Cosmos DB
      const auth = new PlainTextSaslAuthenticator(
        `/dbs/${config.azure.cosmos.database}/colls/${config.azure.cosmos.collection}`,
        config.azure.cosmos.key
      );
      
      // Use Client class for string-based queries (compatible with Azure Cosmos DB)
      this.client = new Client(
        `wss://${host}:${port}/gremlin`,
        {
          authenticator: auth,
          traversalsource: 'g',
          // Use GraphSON v2 as required by Azure Cosmos DB
          mimeType: 'application/vnd.gremlin-v2.0+json',
          // Connection settings for Azure Cosmos DB
          pingEnabled: false,
          pingInterval: 30000,
          pongTimeout: 30000
        }
      );

      // Test the connection with a simple string query
      console.log(chalk.blue('Testing Cosmos DB connection...'));
      const result = await this.client.submit('g.V().limit(1)');
      console.log(chalk.gray(`Connection test result: ${result._items.length} vertices found`));
      
      console.log(chalk.green('✓ Connected to Cosmos DB Gremlin API'));
      return true;
      
    } catch (error) {
      console.error(chalk.red('Failed to connect to Cosmos DB:'), error.message);
      console.error(chalk.gray('Connection details:'));
      console.error(chalk.gray(`  Host: ${config.azure.cosmos.endpoint}`));
      console.error(chalk.gray(`  Database: ${config.azure.cosmos.database}`));
      console.error(chalk.gray(`  Collection: ${config.azure.cosmos.collection}`));
      console.error(chalk.gray('Full error:'), error);
      throw error;
    }
  }

  async disconnect() {
    if (this.client) {
      await this.client.close();
      console.log(chalk.blue('Disconnected from Cosmos DB'));
    }
  }

  async clearGraph() {
    try {
      // Use string-based query to clear the graph
      const result = await this.client.submit('g.V().limit(1000)');
      const vertices = result._items;
      
      if (vertices.length > 0) {
        await this.client.submit('g.V().drop()');
        console.log(chalk.yellow(`Graph cleared - removed ${vertices.length} vertices`));
      } else {
        console.log(chalk.yellow('Graph is already empty'));
      }
    } catch (error) {
      console.error(chalk.red('Error clearing graph:'), error);
      // Don't throw error for clearing - it's not critical
      console.log(chalk.yellow('Continuing without clearing graph...'));
    }
  }

  async addDocument(document) {
    try {
      // Add document node
      const docVertex = await this.g
        .addV('document')
        .property('id', document.id)
        .property('fileName', document.fileName)
        .property('title', document.title)
        .property('content', document.content.substring(0, 1000)) // Truncate for storage
        .property('pageCount', document.metadata.pageCount)
        .property('processedAt', document.metadata.processedAt.toISOString())
        .next();

      console.log(chalk.blue(`Added document vertex: ${document.fileName}`));

      // Add chunks as vertices connected to document
      for (const chunk of document.chunks) {
        const chunkVertex = await this.g
          .addV('chunk')
          .property('id', chunk.id)
          .property('text', chunk.text)
          .property('embedding', JSON.stringify(chunk.embedding || []))
          .property('startIndex', chunk.startIndex)
          .property('length', chunk.length)
          .next();

        // Connect chunk to document
        await this.g
          .V(docVertex.value.id)
          .addE('contains')
          .to(this.g.V(chunkVertex.value.id))
          .iterate();
      }

      // Add entities as vertices
      const entityVertices = {};
      for (const entity of document.entities) {
        const entityId = `${entity.type}_${entity.text.replace(/[^a-zA-Z0-9]/g, '_')}`;
        
        try {
          // Check if entity already exists
          const existingEntity = await this.g.V().has('id', entityId).next();
          
          if (!existingEntity.done) {
            entityVertices[entity.text] = existingEntity.value;
          } else {
            // Create new entity
            const entityVertex = await this.g
              .addV('entity')
              .property('id', entityId)
              .property('text', entity.text)
              .property('type', entity.type)
              .property('confidence', entity.confidence || 0.5)
              .next();
            
            entityVertices[entity.text] = entityVertex.value;
          }

          // Connect entity to document
          await this.g
            .V(docVertex.value.id)
            .addE('mentions')
            .to(this.g.V(entityVertices[entity.text].id))
            .iterate();

        } catch (error) {
          console.error(chalk.yellow(`Warning: Failed to add entity ${entity.text}:`), error);
        }
      }

      // Add relationships between entities
      for (const relationship of document.relationships) {
        const sourceEntity = entityVertices[relationship.source];
        const targetEntity = entityVertices[relationship.target];
        
        if (sourceEntity && targetEntity) {
          try {
            await this.g
              .V(sourceEntity.id)
              .addE(relationship.relationship.toLowerCase())
              .to(this.g.V(targetEntity.id))
              .property('confidence', relationship.confidence || 0.5)
              .property('sourceDocument', document.id)
              .iterate();
          } catch (error) {
            console.error(chalk.yellow(`Warning: Failed to add relationship ${relationship.relationship}:`), error);
          }
        }
      }

      console.log(chalk.green(`✓ Added document to graph: ${document.fileName}`));
      return docVertex.value;

    } catch (error) {
      console.error(chalk.red(`Error adding document to graph: ${error.message}`));
      throw error;
    }
  }

  async findSimilarChunks(queryEmbedding, limit = 5) {
    try {
      // Since Cosmos DB Gremlin doesn't support vector similarity directly,
      // we'll retrieve chunks and compute similarity in memory
      const chunks = await this.g.V().hasLabel('chunk').valueMap(true).limit(100).toList();
      
      if (chunks.length === 0) {
        console.log(chalk.yellow('No chunks found in graph'));
        return [];
      }
      
      const similarities = chunks
        .map(chunk => {
          try {
            const embedding = chunk.embedding ? JSON.parse(chunk.embedding[0]) : [];
            const similarity = this.cosineSimilarity(queryEmbedding, embedding);
            
            return {
              id: chunk.id[0],
              text: chunk.text[0],
              similarity,
              startIndex: chunk.startIndex ? chunk.startIndex[0] : 0,
              length: chunk.length ? chunk.length[0] : 0
            };
          } catch (parseError) {
            console.warn(chalk.yellow(`Warning: Error parsing chunk data:`, parseError.message));
            return null;
          }
        })
        .filter(chunk => chunk && chunk.similarity > 0)
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, limit);

      return similarities;
    } catch (error) {
      console.error(chalk.red('Error finding similar chunks:'), error);
      // Return empty array instead of throwing to allow graceful degradation
      return [];
    }
  }

  async findEntitiesByType(entityType) {
    try {
      const entities = await this.g
        .V()
        .hasLabel('entity')
        .has('type', entityType)
        .valueMap(true)
        .limit(50)
        .toList();

      return entities.map(entity => ({
        id: entity.id[0],
        text: entity.text[0],
        type: entity.type[0],
        confidence: entity.confidence ? entity.confidence[0] : 0.5
      }));
    } catch (error) {
      console.error(chalk.red(`Error finding entities of type ${entityType}:`), error);
      return [];
    }
  }

  async findRelatedEntities(entityText, maxHops = 2) {
    try {
      const relatedEntities = await this.g
        .V()
        .has('entity', 'text', entityText)
        .repeat(this.g.bothE().otherV().hasLabel('entity'))
        .times(maxHops)
        .dedup()
        .valueMap(true)
        .toList();

      return relatedEntities.map(entity => ({
        id: entity.id[0],
        text: entity.text[0],
        type: entity.type[0],
        confidence: entity.confidence[0]
      }));
    } catch (error) {
      console.error(chalk.red(`Error finding related entities for ${entityText}:`), error);
      throw error;
    }
  }

  async getDocumentContext(entityText, maxDocuments = 3) {
    try {
      // Find documents that mention the entity
      const documents = await this.g
        .V()
        .has('entity', 'text', entityText)
        .inE('mentions')
        .outV()
        .hasLabel('document')
        .limit(maxDocuments)
        .valueMap(true)
        .toList();

      return documents.map(doc => ({
        id: doc.id[0],
        fileName: doc.fileName[0],
        title: doc.title[0],
        content: doc.content[0]
      }));
    } catch (error) {
      console.error(chalk.red(`Error getting document context for ${entityText}:`), error);
      throw error;
    }
  }

  async traverseGraphPath(startEntity, endEntity, maxHops = 3) {
    try {
      const paths = await this.g
        .V()
        .has('entity', 'text', startEntity)
        .repeat(this.g.bothE().otherV().hasLabel('entity').simplePath())
        .until(this.g.has('text', endEntity))
        .times(maxHops)
        .path()
        .limit(5)
        .toList();

      return paths.map(path => ({
        entities: path.objects.filter(obj => obj.label === 'entity').map(obj => obj.properties.text[0].value),
        relationships: path.objects.filter(obj => obj.label !== 'entity').map(obj => obj.label)
      }));
    } catch (error) {
      console.error(chalk.red(`Error traversing graph path from ${startEntity} to ${endEntity}:`), error);
      return [];
    }
  }

  async getGraphStats() {
    try {
      const [documentCount, entityCount, chunkCount, edgeCount] = await Promise.all([
        this.g.V().hasLabel('document').count().next(),
        this.g.V().hasLabel('entity').count().next(),
        this.g.V().hasLabel('chunk').count().next(),
        this.g.E().count().next()
      ]);

      return {
        documents: documentCount.value,
        entities: entityCount.value,
        chunks: chunkCount.value,
        relationships: edgeCount.value
      };
    } catch (error) {
      console.error(chalk.red('Error getting graph stats:'), error);
      return { documents: 0, entities: 0, chunks: 0, relationships: 0 };
    }
  }

  // Helper function for cosine similarity
  cosineSimilarity(vecA, vecB) {
    if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
    
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    
    for (let i = 0; i < vecA.length; i++) {
      dotProduct += vecA[i] * vecB[i];
      normA += vecA[i] * vecA[i];
      normB += vecB[i] * vecB[i];
    }
    
    const norm = Math.sqrt(normA) * Math.sqrt(normB);
    return norm === 0 ? 0 : dotProduct / norm;
  }
}

export default CosmosGraphClient;
