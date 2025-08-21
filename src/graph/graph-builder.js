import PDFIndexer from '../indexer/pdf-indexer.js';
import CosmosGraphClient from './cosmos-client.js';
import { validateGraphConfig } from '../config/index.js';
import chalk from 'chalk';
import ora from 'ora';

class GraphBuilder {
  constructor() {
    this.pdfIndexer = new PDFIndexer();
    this.graphClient = null;
    this.useMockClient = false;
  }

  async initializeGraphClient() {
    if (this.graphClient) return;
    
    // Connect directly to Cosmos DB (no fallback)
    this.graphClient = new CosmosGraphClient();
    await this.graphClient.connect();
    this.useMockClient = false;
    console.log(chalk.green('✓ Using Cosmos DB Gremlin API'));
  }

  async buildKnowledgeGraph(options = {}) {
    const { clearExisting = false, skipIndexing = false } = options;
    
    let spinner = ora('Building knowledge graph...').start();
    
    try {
      // Validate configuration
      validateGraphConfig();
      
      // Connect to graph database
      spinner.text = 'Connecting to graph database...';
      await this.initializeGraphClient();
      
      // Clear existing graph if requested
      if (clearExisting) {
        spinner.text = 'Clearing existing graph...';
        try {
          await this.graphClient.clearGraph();
          console.log(chalk.yellow('✓ Existing graph cleared'));
        } catch (error) {
          console.log(chalk.yellow('⚠️ Skipping graph clearing due to connection issues'));
          console.log(chalk.gray('  Graph will be built incrementally'));
        }
      }
      
      let documents = [];
      
      if (!skipIndexing) {
        // Index PDFs
        spinner.text = 'Processing PDF documents...';
        documents = await this.pdfIndexer.indexPDFs();
        console.log(chalk.green(`✓ Processed ${documents.length} documents`));
      }
      
      // Add documents to graph
      spinner.text = 'Building knowledge graph...';
      console.log(chalk.blue('\n📊 Document Processing Summary:'));
      for (const document of documents) {
        console.log(chalk.gray(`  - ${document.fileName}: ${document.chunks.length} chunks, ${document.entities.length} entities, ${document.relationships.length} relationships`));
        
        // Add document to Cosmos DB graph
        await this.graphClient.addDocument(document);
      }
      
      console.log(chalk.green('✓ Documents added to Cosmos DB graph'));
      
      // Skip graph statistics for now
      const stats = {
        documents: documents.length,
        entities: documents.reduce((sum, doc) => sum + doc.entities.length, 0),
        chunks: documents.reduce((sum, doc) => sum + doc.chunks.length, 0),
        relationships: documents.reduce((sum, doc) => sum + doc.relationships.length, 0)
      };
      
      spinner.succeed('Knowledge graph built successfully!');
      
      console.log(chalk.blue('\n📊 Graph Statistics:'));
      console.log(chalk.gray(`  Documents: ${stats.documents}`));
      console.log(chalk.gray(`  Entities: ${stats.entities}`));
      console.log(chalk.gray(`  Chunks: ${stats.chunks}`));
      console.log(chalk.gray(`  Relationships: ${stats.relationships}`));
      
      return {
        documents: documents.length,
        stats
      };
      
    } catch (error) {
      spinner.fail('Knowledge graph building failed');
      console.error(chalk.red('Error:'), error);
      throw error;
    } finally {
      await this.graphClient.disconnect();
    }
  }

  async analyzeGraph() {
    const spinner = ora('Analyzing knowledge graph...').start();
    
    try {
      await this.graphClient.connect();
      
      const stats = await this.graphClient.getGraphStats();
      
      // Get entity type distribution
      const entityTypes = ['PERSON', 'ORG', 'LOCATION', 'TECH', 'CONCEPT', 'DATE'];
      const entityDistribution = {};
      
      for (const type of entityTypes) {
        const entities = await this.graphClient.findEntitiesByType(type);
        entityDistribution[type] = entities.length;
      }
      
      spinner.succeed('Graph analysis completed!');
      
      console.log(chalk.blue('\n📈 Knowledge Graph Analysis:'));
      console.log(chalk.gray('\nOverall Statistics:'));
      console.log(chalk.gray(`  Documents: ${stats.documents}`));
      console.log(chalk.gray(`  Entities: ${stats.entities}`));
      console.log(chalk.gray(`  Chunks: ${stats.chunks}`));
      console.log(chalk.gray(`  Relationships: ${stats.relationships}`));
      
      console.log(chalk.gray('\nEntity Distribution:'));
      Object.entries(entityDistribution).forEach(([type, count]) => {
        console.log(chalk.gray(`  ${type}: ${count}`));
      });
      
      // Calculate some interesting metrics
      const avgEntitiesPerDoc = stats.entities / Math.max(stats.documents, 1);
      const avgChunksPerDoc = stats.chunks / Math.max(stats.documents, 1);
      const avgRelationshipsPerEntity = stats.relationships / Math.max(stats.entities, 1);
      
      console.log(chalk.gray('\nMetrics:'));
      console.log(chalk.gray(`  Avg entities per document: ${avgEntitiesPerDoc.toFixed(2)}`));
      console.log(chalk.gray(`  Avg chunks per document: ${avgChunksPerDoc.toFixed(2)}`));
      console.log(chalk.gray(`  Avg relationships per entity: ${avgRelationshipsPerEntity.toFixed(2)}`));
      
      return {
        stats,
        entityDistribution,
        metrics: {
          avgEntitiesPerDoc,
          avgChunksPerDoc,
          avgRelationshipsPerEntity
        }
      };
      
    } catch (error) {
      spinner.fail('Graph analysis failed');
      console.error(chalk.red('Error:'), error);
      throw error;
    } finally {
      await this.graphClient.disconnect();
    }
  }

  async findEntityConnections(entityText, maxHops = 2) {
    try {
      await this.graphClient.connect();
      
      const relatedEntities = await this.graphClient.findRelatedEntities(entityText, maxHops);
      const documentContext = await this.graphClient.getDocumentContext(entityText);
      
      console.log(chalk.blue(`\n🔍 Connections for "${entityText}":`));
      
      if (relatedEntities.length > 0) {
        console.log(chalk.gray('\nRelated Entities:'));
        relatedEntities.forEach(entity => {
          console.log(chalk.gray(`  - ${entity.text} (${entity.type})`));
        });
      }
      
      if (documentContext.length > 0) {
        console.log(chalk.gray('\nMentioned in Documents:'));
        documentContext.forEach(doc => {
          console.log(chalk.gray(`  - ${doc.fileName}: ${doc.title}`));
        });
      }
      
      return {
        entity: entityText,
        relatedEntities,
        documentContext
      };
      
    } catch (error) {
      console.error(chalk.red('Error finding entity connections:'), error);
      throw error;
    } finally {
      await this.graphClient.disconnect();
    }
  }

  async findPath(startEntity, endEntity, maxHops = 3) {
    try {
      await this.graphClient.connect();
      
      const paths = await this.graphClient.traverseGraphPath(startEntity, endEntity, maxHops);
      
      console.log(chalk.blue(`\n🛤️  Paths from "${startEntity}" to "${endEntity}":`));
      
      if (paths.length === 0) {
        console.log(chalk.yellow('No paths found between these entities.'));
      } else {
        paths.forEach((path, index) => {
          console.log(chalk.gray(`\nPath ${index + 1}:`));
          console.log(chalk.gray(`  ${path.entities.join(' → ')}`));
        });
      }
      
      return paths;
      
    } catch (error) {
      console.error(chalk.red('Error finding path:'), error);
      throw error;
    } finally {
      await this.graphClient.disconnect();
    }
  }
}

// CLI execution
if (import.meta.url === `file://${process.argv[1]}`) {
  const builder = new GraphBuilder();
  
  const command = process.argv[2] || 'build';
  const entity1 = process.argv[3];
  const entity2 = process.argv[4];
  
  switch (command) {
    case 'build':
      builder.buildKnowledgeGraph({ clearExisting: true })
        .then(result => {
          console.log(chalk.green(`\n✓ Knowledge graph built with ${result.documents} documents`));
        })
        .catch(error => {
          console.error(chalk.red('\n✗ Build failed:'), error);
          process.exit(1);
        });
      break;
      
    case 'analyze':
      builder.analyzeGraph()
        .then(() => {
          console.log(chalk.green('\n✓ Analysis completed'));
        })
        .catch(error => {
          console.error(chalk.red('\n✗ Analysis failed:'), error);
          process.exit(1);
        });
      break;
      
    case 'connections':
      if (!entity1) {
        console.error(chalk.red('Please provide an entity name'));
        process.exit(1);
      }
      builder.findEntityConnections(entity1)
        .then(() => {
          console.log(chalk.green('\n✓ Connections found'));
        })
        .catch(error => {
          console.error(chalk.red('\n✗ Connection search failed:'), error);
          process.exit(1);
        });
      break;
      
    case 'path':
      if (!entity1 || !entity2) {
        console.error(chalk.red('Please provide both start and end entity names'));
        process.exit(1);
      }
      builder.findPath(entity1, entity2)
        .then(() => {
          console.log(chalk.green('\n✓ Path search completed'));
        })
        .catch(error => {
          console.error(chalk.red('\n✗ Path search failed:'), error);
          process.exit(1);
        });
      break;
      
    default:
      console.log(chalk.blue('Usage:'));
      console.log(chalk.gray('  node graph-builder.js build          # Build knowledge graph'));
      console.log(chalk.gray('  node graph-builder.js analyze        # Analyze existing graph'));
      console.log(chalk.gray('  node graph-builder.js connections <entity>  # Find entity connections'));
      console.log(chalk.gray('  node graph-builder.js path <entity1> <entity2>  # Find path between entities'));
      break;
  }
}

export default GraphBuilder;
