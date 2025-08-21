import AzureSearchClient from '../search/azure-search-client.js';
import chalk from 'chalk';

class TraditionalRAG {
  constructor() {
    this.searchClient = new AzureSearchClient();
  }

  async query(userQuery, options = {}) {
    const {
      searchType = 'multimodal', // 'text', 'vector', 'hybrid', 'multimodal'
      maxResults = 5,
      includeImages = true,
      temperature = 0.3,
      maxTokens = 1000
    } = options;

    try {
      console.log(chalk.blue(`🔍 Traditional RAG query: "${userQuery}"`));

      const result = await this.searchClient.performRAG(userQuery, {
        searchType,
        top: maxResults,
        includeImages,
        temperature,
        maxTokens
      });

      console.log(chalk.green('✓ Traditional RAG query completed'));

      return {
        query: userQuery,
        answer: result.answer,
        sources: result.sources,
        searchResults: result.searchResults,
        searchType: result.searchType,
        metadata: {
          resultsFound: result.searchResults.results.length,
          searchType: result.searchType,
          hasImageResults: result.searchResults.hasImageResults || false,
          contextLength: result.context
        }
      };

    } catch (error) {
      console.error(chalk.red('Error in Traditional RAG query:'), error);
      throw error;
    }
  }

  async compareSearchTypes(query, searchTypes = ['text', 'vector', 'hybrid', 'multimodal']) {
    console.log(chalk.blue(`🔄 Comparing search types for: "${query}"`));
    
    const results = {};
    
    for (const searchType of searchTypes) {
      try {
        console.log(chalk.gray(`  Testing ${searchType} search...`));
        const result = await this.query(query, { searchType });
        results[searchType] = result;
      } catch (error) {
        console.error(chalk.yellow(`  Warning: ${searchType} search failed:`, error.message));
        results[searchType] = { error: error.message };
      }
    }

    console.log(chalk.green('✓ Search type comparison completed'));
    return results;
  }

  async explainReasoning(query, result) {
    const reasoning = {
      query,
      searchType: result.searchType,
      steps: [
        {
          step: 1,
          description: 'Query Processing',
          details: `Processed query using ${result.searchType} search`
        },
        {
          step: 2,
          description: 'Document Retrieval',
          details: `Found ${result.metadata.resultsFound} relevant documents`,
          searchDetails: {
            type: result.searchType,
            hasImages: result.metadata.hasImageResults
          }
        },
        {
          step: 3,
          description: 'Context Preparation',
          details: `Prepared context from top ${result.sources.length} sources`,
          contextLength: result.metadata.contextLength
        },
        {
          step: 4,
          description: 'Answer Generation',
          details: 'Generated answer using retrieved context with language model'
        }
      ],
      sources: result.sources.map((source, index) => ({
        index: index + 1,
        title: source.title,
        fileName: source.fileName,
        score: source.score || source.hybridScore || source.similarity,
        hasImage: !!source.imageContent
      }))
    };

    return reasoning;
  }

  async benchmark(queries, options = {}) {
    const { iterations = 1, searchType = 'multimodal' } = options;
    
    console.log(chalk.blue(`🏃 Benchmarking Traditional RAG with ${queries.length} queries`));
    
    const results = [];
    const timings = [];
    
    for (let i = 0; i < iterations; i++) {
      for (const query of queries) {
        const startTime = Date.now();
        
        try {
          const result = await this.query(query, { searchType });
          const endTime = Date.now();
          
          timings.push(endTime - startTime);
          results.push({
            query,
            success: true,
            responseTime: endTime - startTime,
            resultsCount: result.metadata.resultsFound,
            answerLength: result.answer.length
          });
          
        } catch (error) {
          const endTime = Date.now();
          timings.push(endTime - startTime);
          results.push({
            query,
            success: false,
            error: error.message,
            responseTime: endTime - startTime
          });
        }
      }
    }
    
    const stats = {
      totalQueries: results.length,
      successRate: results.filter(r => r.success).length / results.length,
      averageResponseTime: timings.reduce((a, b) => a + b, 0) / timings.length,
      minResponseTime: Math.min(...timings),
      maxResponseTime: Math.max(...timings),
      averageResultsPerQuery: results.filter(r => r.success).reduce((sum, r) => sum + (r.resultsCount || 0), 0) / results.filter(r => r.success).length
    };
    
    console.log(chalk.green('✓ Traditional RAG benchmark completed'));
    console.log(chalk.gray(`  Success Rate: ${(stats.successRate * 100).toFixed(1)}%`));
    console.log(chalk.gray(`  Avg Response Time: ${stats.averageResponseTime.toFixed(0)}ms`));
    console.log(chalk.gray(`  Avg Results per Query: ${stats.averageResultsPerQuery.toFixed(1)}`));
    
    return {
      results,
      stats,
      searchType
    };
  }
}

export default TraditionalRAG;
