import { SearchClient, AzureKeyCredential } from '@azure/search-documents';
import { OpenAIClient, AzureKeyCredential as OpenAICredential } from '@azure/openai';
import { config } from '../config/index.js';
import chalk from 'chalk';

class AzureSearchClient {
  constructor() {
    this.searchClient = new SearchClient(
      config.azure.search.endpoint,
      config.azure.search.indexName,
      new AzureKeyCredential(config.azure.search.apiKey)
    );
    
    this.openaiClient = new OpenAIClient(
      config.azure.openai.endpoint,
      new OpenAICredential(config.azure.openai.apiKey)
    );
  }

  async searchDocuments(query, options = {}) {
    const {
      top = 5,
      searchMode = 'all',
      queryType = 'semantic',
      useSemanticSearch = true,
      includeFacets = false
    } = options;

    try {
      console.log(chalk.blue(`🔍 Searching for: "${query}"`));

      const searchOptions = {
        top,
        searchMode,
        queryType: useSemanticSearch ? 'semantic' : 'simple',
        includeTotalCount: true
        // Remove select to get all fields from the index
      };

      // Skip facets for now to avoid field name issues
      // if (includeFacets) {
      //   searchOptions.facets = ['fileName', 'metadata/pageCount'];
      // }

      const searchResults = await this.searchClient.search(query, searchOptions);
      
      const results = [];
      for await (const result of searchResults.results) {
        results.push({
          // Use correct field mapping based on the actual index structure
          id: result.document.content_id || result.document.text_document_id || result.document.id || 'unknown',
          title: result.document.document_title || result.document.title || result.document.name || 'Untitled',
          fileName: result.document.document_title || result.document.fileName || result.document.filename || 'Unknown File',
          content: result.document.content_text || result.document.content || result.document.text || '',
          imageContent: result.document.imageContent || result.document.images || result.document.normalized_images || '',
          metadata: result.document.metadata || {},
          score: result.score,
          highlights: result.highlights,
          searchScore: result.searchScore,
          // Include all original document fields for debugging
          originalDocument: result.document
        });
      }

      console.log(chalk.green(`✓ Found ${results.length} results`));
      
      return {
        results,
        totalCount: searchResults.count,
        facets: searchResults.facets
      };

    } catch (error) {
      console.error(chalk.red('Error searching documents:'), error);
      throw error;
    }
  }

  async vectorSearch(query, options = {}) {
    const {
      top = 5,
      vectorFields = ['contentVector'],
      threshold = 0.7
    } = options;

    try {
      // Generate embedding for the query
      const embeddingResponse = await this.openaiClient.getEmbeddings(
        config.azure.openai.embeddingDeployment,
        [query]
      );
      
      const queryVector = embeddingResponse.data[0].embedding;

      console.log(chalk.blue(`🔍 Vector search for: "${query}"`));

      const searchOptions = {
        top,
        vectors: [{
          value: queryVector,
          kNearestNeighborsCount: top,
          fields: vectorFields
        }],

        filter: `searchScore ge ${threshold}`
      };

      const searchResults = await this.searchClient.search('*', searchOptions);
      
      const results = [];
      for await (const result of searchResults.results) {
        results.push({
          id: result.document.content_id || result.document.text_document_id || result.document.id || 'unknown',
          title: result.document.document_title || result.document.title || result.document.name || 'Untitled',
          fileName: result.document.document_title || result.document.fileName || result.document.filename || 'Unknown File',
          content: result.document.content_text || result.document.content || result.document.text || '',
          imageContent: result.document.imageContent || result.document.images || result.document.normalized_images || '',
          metadata: result.document.metadata || {},
          score: result.score,
          similarity: result.searchScore
        });
      }

      console.log(chalk.green(`✓ Found ${results.length} vector results`));
      
      return {
        results,
        queryVector
      };

    } catch (error) {
      console.error(chalk.red('Error in vector search:'), error);
      throw error;
    }
  }

  async hybridSearch(query, options = {}) {
    const {
      top = 5,
      textWeight = 0.5,
      vectorWeight = 0.5,
      useSemanticRanking = true
    } = options;

    try {
      console.log(chalk.blue(`🔍 Hybrid search for: "${query}"`));

      // Generate embedding for vector component
      const embeddingResponse = await this.openaiClient.getEmbeddings(
        config.azure.openai.embeddingDeployment,
        [query]
      );
      
      const queryVector = embeddingResponse.data[0].embedding;

      const searchOptions = {
        top: top * 2, // Get more results for reranking
        searchText: query,
        vectors: [{
          value: queryVector,
          kNearestNeighborsCount: top * 2,
          fields: ['contentVector']
        }],
        queryType: useSemanticRanking ? 'semantic' : 'simple',
        searchMode: 'all',

      };

      const searchResults = await this.searchClient.search(query, searchOptions);
      
      const results = [];
      for await (const result of searchResults.results) {
        // Combine text and vector scores
        const textScore = result.score || 0;
        const vectorScore = result.searchScore || 0;
        const hybridScore = (textScore * textWeight) + (vectorScore * vectorWeight);

        results.push({
          id: result.document.content_id || result.document.text_document_id || result.document.id || 'unknown',
          title: result.document.document_title || result.document.title || result.document.name || 'Untitled',
          fileName: result.document.document_title || result.document.fileName || result.document.filename || 'Unknown File',
          content: result.document.content_text || result.document.content || result.document.text || '',
          imageContent: result.document.imageContent || result.document.images || result.document.normalized_images || '',
          metadata: result.document.metadata || {},
          textScore,
          vectorScore,
          hybridScore,
          highlights: result.highlights
        });
      }

      // Sort by hybrid score and limit results
      const rankedResults = results
        .sort((a, b) => b.hybridScore - a.hybridScore)
        .slice(0, top);

      console.log(chalk.green(`✓ Found ${rankedResults.length} hybrid results`));
      
      return {
        results: rankedResults,
        queryVector
      };

    } catch (error) {
      console.error(chalk.red('Error in hybrid search:'), error);
      throw error;
    }
  }

  async multimodalSearch(query, options = {}) {
    const {
      top = 5,
      includeImages = true,
      imageWeight = 0.3,
      textWeight = 0.7
    } = options;

    try {
      console.log(chalk.blue(`🔍 Multimodal search for: "${query}"`));

      // Perform hybrid search on text content
      const textResults = await this.hybridSearch(query, { 
        top: Math.ceil(top * 1.5),
        textWeight: 1.0,
        vectorWeight: 1.0
      });

      let finalResults = textResults.results;

      if (includeImages) {
        // Search for image content as well (without specifying fields to be more flexible)
        const imageSearchOptions = {
          top: Math.ceil(top * 0.5),
          searchText: query
        };

        const imageResults = await this.searchClient.search(query, imageSearchOptions);
        
        const imageResultsArray = [];
        for await (const result of imageResults.results) {
          imageResultsArray.push({
            id: result.document.content_id || result.document.text_document_id || result.document.id || 'unknown',
            title: result.document.document_title || result.document.title || result.document.name || 'Untitled',
            fileName: result.document.document_title || result.document.fileName || result.document.filename || 'Unknown File',
            content: result.document.content_text || result.document.content || result.document.text || '',
            imageContent: result.document.imageContent || result.document.images || result.document.normalized_images || '',
            metadata: result.document.metadata || {},
            score: result.score,
            highlights: result.highlights,
            isImageResult: true
          });
        }

        // Combine and rerank results
        const combinedResults = [...finalResults, ...imageResultsArray];
        
        // Deduplicate by document ID and rerank
        const uniqueResults = new Map();
        combinedResults.forEach(result => {
          const existing = uniqueResults.get(result.id);
          if (!existing) {
            uniqueResults.set(result.id, result);
          } else {
            // Merge scores for documents found in both text and image search
            const combinedScore = existing.isImageResult 
              ? (existing.score * imageWeight) + (result.hybridScore || result.score || 0) * textWeight
              : (existing.hybridScore || existing.score || 0) * textWeight + (result.score * imageWeight);
            
            uniqueResults.set(result.id, {
              ...existing,
              score: combinedScore,
              isMultimodal: true,
              highlights: { ...existing.highlights, ...result.highlights }
            });
          }
        });

        finalResults = Array.from(uniqueResults.values())
          .sort((a, b) => (b.score || 0) - (a.score || 0))
          .slice(0, top);
      }

      console.log(chalk.green(`✓ Found ${finalResults.length} multimodal results`));
      
      return {
        results: finalResults,
        hasImageResults: includeImages
      };

    } catch (error) {
      console.error(chalk.red('Error in multimodal search:'), error);
      throw error;
    }
  }

  async generateAnswer(query, searchResults, options = {}) {
    const {
      maxTokens = 1000,
      temperature = 0.3,
      includeSourceCitations = true
    } = options;

    try {
      // Prepare context from search results
      const context = searchResults.results
        .slice(0, 5) // Use top 5 results for context
        .map((result, index) => {
          let content = `[${index + 1}] ${result.title || result.fileName}\n${(result.content || '').substring(0, 2000)}`; // Increased from 500 to 2000
          
          if (result.imageContent) {
            content += `\nImage content: ${(result.imageContent || '').substring(0, 500)}`; // Increased from 200 to 500
          }
          
          return content;
        })
        .join('\n\n');

      const prompt = `Based on the following search results, provide a comprehensive and well-formatted answer to the user's question. 

FORMATTING REQUIREMENTS:
- Use clear paragraph breaks for different topics
- Use bullet points (•) for lists when appropriate
- Use **bold text** for key terms and headings
- Use proper spacing between sections
- Keep the response readable and well-structured
${includeSourceCitations ? '- Include source citations using [1], [2], etc. format at the end' : ''}

Question: ${query}

Search Results:
${context}

Please provide a well-formatted, comprehensive answer:`;



      const response = await this.openaiClient.getChatCompletions(
        config.azure.openai.deploymentName,
        [{ role: 'user', content: prompt }],
        {
          maxTokens,
          temperature
        }
      );

      const answer = response.choices[0].message.content;

      console.log(chalk.green('✓ Generated RAG answer'));

      return {
        answer,
        sources: searchResults.results.slice(0, 5),
        query,
        context: context.length
      };

    } catch (error) {
      console.error(chalk.red('Error generating answer:'), error);
      throw error;
    }
  }

  async performRAG(query, options = {}) {
    const {
      searchType = 'multimodal', // 'text', 'vector', 'hybrid', 'multimodal'
      ...searchOptions
    } = options;

    try {
      console.log(chalk.blue(`🤖 Performing ${searchType.toUpperCase()} RAG for: "${query}"`));

      let searchResults;
      
      switch (searchType) {
        case 'text':
          searchResults = await this.searchDocuments(query, searchOptions);
          break;
        case 'vector':
          searchResults = await this.vectorSearch(query, searchOptions);
          break;
        case 'hybrid':
          searchResults = await this.hybridSearch(query, searchOptions);
          break;
        case 'multimodal':
        default:
          searchResults = await this.multimodalSearch(query, searchOptions);
          break;
      }

      if (searchResults.results.length === 0) {
        return {
          answer: "I couldn't find any relevant information to answer your question.",
          sources: [],
          searchResults,
          searchType
        };
      }

      const ragResponse = await this.generateAnswer(query, searchResults, options);

      return {
        ...ragResponse,
        searchResults,
        searchType
      };

    } catch (error) {
      console.error(chalk.red('Error performing RAG:'), error);
      throw error;
    }
  }
}

export default AzureSearchClient;
