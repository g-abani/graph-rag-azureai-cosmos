import fs from 'fs/promises';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse');
import { config } from '../config/index.js';
import { OpenAIClient, AzureKeyCredential } from '@azure/openai';
import { v4 as uuidv4 } from 'uuid';
import chalk from 'chalk';
import ora from 'ora';

class PDFIndexer {
  constructor() {
    this.openaiClient = new OpenAIClient(
      config.azure.openai.endpoint,
      new AzureKeyCredential(config.azure.openai.apiKey)
    );
  }

  async indexPDFs() {
    const spinner = ora('Starting PDF indexing process...').start();
    
    try {
      const pdfFiles = await this.getPDFFiles();
      console.log(chalk.blue(`\nFound ${pdfFiles.length} PDF files to process:`));
      pdfFiles.forEach(file => console.log(chalk.gray(`  - ${path.basename(file)}`)));

      const processedDocuments = [];

      for (const pdfFile of pdfFiles) {
        spinner.text = `Processing ${path.basename(pdfFile)}...`;
        
        const document = await this.processPDF(pdfFile);
        processedDocuments.push(document);
        
        console.log(chalk.green(`✓ Processed: ${path.basename(pdfFile)}`));
      }

      spinner.succeed('PDF indexing completed!');
      return processedDocuments;

    } catch (error) {
      spinner.fail('PDF indexing failed');
      console.error(chalk.red('Error during indexing:'), error);
      throw error;
    }
  }

  async getPDFFiles() {
    try {
      const files = await fs.readdir(config.pdf.sourcePath);
      return files
        .filter(file => file.toLowerCase().endsWith('.pdf'))
        .map(file => path.join(config.pdf.sourcePath, file));
    } catch (error) {
      throw new Error(`Cannot read PDF directory: ${error.message}`);
    }
  }

  async processPDF(filePath) {
    try {
      // Read and parse PDF
      const pdfBuffer = await fs.readFile(filePath);
      const pdfData = await pdfParse(pdfBuffer);
      
      // Extract metadata
      const fileName = path.basename(filePath, '.pdf');
      const fileStats = await fs.stat(filePath);
      
      // Create document chunks
      const chunks = this.createTextChunks(pdfData.text);
      
      // Generate embeddings for chunks
      const chunksWithEmbeddings = await this.generateEmbeddings(chunks);
      
      // Extract entities and relationships
      const entities = await this.extractEntities(pdfData.text);
      const relationships = await this.extractRelationships(pdfData.text, entities);
      
      return {
        id: uuidv4(),
        fileName,
        filePath,
        title: this.extractTitle(pdfData.text) || fileName,
        content: pdfData.text,
        chunks: chunksWithEmbeddings,
        entities,
        relationships,
        metadata: {
          pageCount: pdfData.numpages,
          fileSize: fileStats.size,
          createdAt: fileStats.birthtime,
          modifiedAt: fileStats.mtime,
          processedAt: new Date()
        }
      };
      
    } catch (error) {
      console.error(chalk.red(`Error processing PDF ${filePath}:`), error);
      throw error;
    }
  }

  createTextChunks(text) {
    const { chunkSize, chunkOverlap } = config.pdf;
    const chunks = [];
    
    // Clean and normalize text
    const cleanText = text
      .replace(/\s+/g, ' ')
      .replace(/\n+/g, '\n')
      .trim();
    
    // Split into sentences for better chunk boundaries
    const sentences = cleanText.split(/(?<=[.!?])\s+/);
    
    let currentChunk = '';
    let chunkId = 0;
    
    for (const sentence of sentences) {
      if ((currentChunk + sentence).length <= chunkSize) {
        currentChunk += (currentChunk ? ' ' : '') + sentence;
      } else {
        if (currentChunk) {
          chunks.push({
            id: `chunk_${chunkId++}`,
            text: currentChunk,
            startIndex: text.indexOf(currentChunk),
            length: currentChunk.length
          });
        }
        
        // Handle overlap
        if (chunkOverlap > 0 && chunks.length > 0) {
          const lastChunk = chunks[chunks.length - 1];
          const overlapText = lastChunk.text.slice(-chunkOverlap);
          currentChunk = overlapText + ' ' + sentence;
        } else {
          currentChunk = sentence;
        }
      }
    }
    
    // Add the last chunk
    if (currentChunk) {
      chunks.push({
        id: `chunk_${chunkId}`,
        text: currentChunk,
        startIndex: text.lastIndexOf(currentChunk),
        length: currentChunk.length
      });
    }
    
    return chunks;
  }

  async generateEmbeddings(chunks) {
    const chunksWithEmbeddings = [];
    
    for (const chunk of chunks) {
      try {
        const response = await this.openaiClient.getEmbeddings(
          config.azure.openai.embeddingDeployment,
          [chunk.text]
        );
        
        chunksWithEmbeddings.push({
          ...chunk,
          embedding: response.data[0].embedding
        });
        
      } catch (error) {
        console.error(chalk.yellow(`Warning: Failed to generate embedding for chunk ${chunk.id}:`), error);
        chunksWithEmbeddings.push(chunk);
      }
    }
    
    return chunksWithEmbeddings;
  }

  async extractEntities(text) {
    try {
      const prompt = `Extract key entities from the following text. Identify:
1. People (PERSON)
2. Organizations (ORG)
3. Locations (LOCATION)
4. Technologies/Products (TECH)
5. Concepts/Topics (CONCEPT)
6. Dates/Times (DATE)

Return as JSON array with format: [{"text": "entity name", "type": "ENTITY_TYPE", "confidence": 0.9}]

Text: ${text.substring(0, 3000)}...`;

      const response = await this.openaiClient.getChatCompletions(
        config.azure.openai.deploymentName,
        [{ role: 'user', content: prompt }],
        {
          temperature: 0.1,
          maxTokens: 1000
        }
      );

      const content = response.choices[0].message.content;
      
      try {
        // Extract JSON from response
        const jsonMatch = content.match(/\[.*\]/s);
        if (jsonMatch) {
          return JSON.parse(jsonMatch[0]);
        }
        return [];
      } catch (parseError) {
        console.error(chalk.yellow('Failed to parse entities JSON, returning empty array'));
        return [];
      }
      
    } catch (error) {
      console.error(chalk.yellow('Warning: Failed to extract entities:'), error);
      return [];
    }
  }

  async extractRelationships(text, entities) {
    if (!entities || entities.length < 2) return [];
    
    try {
      const entityNames = entities.map(e => e.text).join(', ');
      
      const prompt = `Given these entities: ${entityNames}

Find relationships between them in the text. Return as JSON array with format:
[{"source": "entity1", "target": "entity2", "relationship": "relationship_type", "confidence": 0.8}]

Common relationship types: WORKS_AT, LOCATED_IN, PART_OF, USES, CREATED_BY, RELATED_TO, MENTIONS

Text: ${text.substring(0, 2000)}...`;

      const response = await this.openaiClient.getChatCompletions(
        config.azure.openai.deploymentName,
        [{ role: 'user', content: prompt }],
        {
          temperature: 0.1,
          maxTokens: 800
        }
      );

      const content = response.choices[0].message.content;
      
      try {
        const jsonMatch = content.match(/\[.*\]/s);
        if (jsonMatch) {
          return JSON.parse(jsonMatch[0]);
        }
        return [];
      } catch (parseError) {
        console.error(chalk.yellow('Failed to parse relationships JSON, returning empty array'));
        return [];
      }
      
    } catch (error) {
      console.error(chalk.yellow('Warning: Failed to extract relationships:'), error);
      return [];
    }
  }

  extractTitle(text) {
    // Simple title extraction - first non-empty line that looks like a title
    const lines = text.split('\n').map(line => line.trim()).filter(line => line.length > 0);
    
    for (const line of lines.slice(0, 10)) {
      if (line.length > 5 && line.length < 100 && !line.includes('.') && !line.includes(',')) {
        return line;
      }
    }
    
    return null;
  }
}

// CLI execution
if (import.meta.url === `file://${process.argv[1]}`) {
  const indexer = new PDFIndexer();
  
  indexer.indexPDFs()
    .then(documents => {
      console.log(chalk.green(`\n✓ Successfully processed ${documents.length} documents`));
      console.log(chalk.blue('\nProcessed documents:'));
      documents.forEach(doc => {
        console.log(chalk.gray(`  - ${doc.fileName}: ${doc.chunks.length} chunks, ${doc.entities.length} entities, ${doc.relationships.length} relationships`));
      });
    })
    .catch(error => {
      console.error(chalk.red('\n✗ Indexing failed:'), error);
      process.exit(1);
    });
}

export default PDFIndexer;
