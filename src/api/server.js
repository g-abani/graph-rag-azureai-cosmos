import express from 'express';
import cors from 'cors';
import { config, validateConfig } from '../config/index.js';
import GraphRAG from '../rag/graph-rag.js';
import TraditionalRAG from '../rag/traditional-rag.js';
// RAGComparison functionality is now handled by individual endpoints
import GraphBuilder from '../graph/graph-builder.js';
import PDFIndexer from '../indexer/pdf-indexer.js';
import chalk from 'chalk';

const app = express();

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Serve static files with no-cache headers for development
app.use(express.static('public', {
  setHeaders: (res, path) => {
    if (path.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// Initialize RAG systems
const graphRAG = new GraphRAG();
const traditionalRAG = new TraditionalRAG();
// Individual RAG instances are created as needed
const graphBuilder = new GraphBuilder();
const pdfIndexer = new PDFIndexer();

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// Configuration endpoint
app.get('/api/config', (req, res) => {
  try {
    validateConfig();
    res.json({ 
      status: 'configured',
      services: {
        openai: !!config.azure.openai.endpoint,
        cosmos: !!config.azure.cosmos.endpoint,
        search: !!config.azure.search.endpoint
      }
    });
  } catch (error) {
    res.status(500).json({ 
      status: 'misconfigured', 
      error: error.message 
    });
  }
});

// GraphRAG query endpoint
app.post('/api/graphrag/query', async (req, res) => {
  try {
    const { query, options = {} } = req.body;
    
    if (!query) {
      return res.status(400).json({ error: 'Query is required' });
    }

    console.log(chalk.blue(`API: GraphRAG query - ${query}`));
    
    const result = await graphRAG.query(query, options);
    
    res.json({
      success: true,
      result,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error(chalk.red('GraphRAG API Error:'), error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Traditional RAG query endpoint
app.post('/api/traditional-rag/query', async (req, res) => {
  try {
    const { query, options = {} } = req.body;
    
    if (!query) {
      return res.status(400).json({ error: 'Query is required' });
    }

    console.log(chalk.blue(`API: Traditional RAG query - ${query}`));
    
    const result = await traditionalRAG.query(query, options);
    
    res.json({
      success: true,
      result,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error(chalk.red('Traditional RAG API Error:'), error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Compare RAG approaches endpoint
app.post('/api/compare', async (req, res) => {
  try {
    const { query, options = {} } = req.body;
    
    if (!query) {
      return res.status(400).json({ error: 'Query is required' });
    }

    console.log(chalk.blue(`API: RAG comparison - ${query}`));
    
    // Run both RAG approaches
    const results = {
      query,
      timestamp: new Date().toISOString(),
      graphRAG: null,
      traditionalRAG: null
    };

    try {
      const graphStartTime = Date.now();
      results.graphRAG = await graphRAG.query(query, options.graphOptions || {});
      results.graphRAG.responseTime = Date.now() - graphStartTime;
    } catch (error) {
      results.graphRAG = { error: error.message };
    }

    try {
      const traditionalStartTime = Date.now();
      results.traditionalRAG = await traditionalRAG.query(query, options.traditionalOptions || { searchType: 'multimodal' });
      results.traditionalRAG.responseTime = Date.now() - traditionalStartTime;
    } catch (error) {
      results.traditionalRAG = { error: error.message };
    }
    
    res.json({
      success: true,
      result: results,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error(chalk.red('Comparison API Error:'), error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Benchmark endpoint
app.post('/api/benchmark', async (req, res) => {
  try {
    const { queries = [], options = {} } = req.body;
    
    if (!queries || queries.length === 0) {
      return res.status(400).json({ error: 'Queries array is required' });
    }

    console.log(chalk.blue(`API: Running benchmark with ${queries.length} queries`));
    
    const results = {
      queries: queries.length,
      timestamp: new Date().toISOString(),
      graphRAG: { results: [], stats: {} },
      traditionalRAG: { results: [], stats: {} }
    };

    // Run benchmark for each query
    for (const query of queries) {
      try {
        // GraphRAG
        const graphStartTime = Date.now();
        const graphResult = await graphRAG.query(query, options.graphOptions || {});
        const graphTime = Date.now() - graphStartTime;
        
        results.graphRAG.results.push({
          query,
          responseTime: graphTime,
          success: true
        });
      } catch (error) {
        results.graphRAG.results.push({
          query,
          error: error.message,
          success: false
        });
      }

      try {
        // Traditional RAG
        const traditionalStartTime = Date.now();
        const traditionalResult = await traditionalRAG.query(query, options.traditionalOptions || { searchType: 'multimodal' });
        const traditionalTime = Date.now() - traditionalStartTime;
        
        results.traditionalRAG.results.push({
          query,
          responseTime: traditionalTime,
          success: true
        });
      } catch (error) {
        results.traditionalRAG.results.push({
          query,
          error: error.message,
          success: false
        });
      }
    }
    
    res.json({
      success: true,
      result: results,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error(chalk.red('Benchmark API Error:'), error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Graph building endpoints
app.post('/api/graph/build', async (req, res) => {
  try {
    const { clearExisting = false, skipIndexing = false } = req.body;
    
    console.log(chalk.blue('API: Building knowledge graph'));
    
    const result = await graphBuilder.buildKnowledgeGraph({ 
      clearExisting, 
      skipIndexing 
    });
    
    res.json({
      success: true,
      result,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error(chalk.red('Graph Build API Error:'), error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

app.get('/api/graph/stats', async (req, res) => {
  try {
    console.log(chalk.blue('API: Getting graph statistics'));
    
    const result = await graphBuilder.analyzeGraph();
    
    res.json({
      success: true,
      result,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error(chalk.red('Graph Stats API Error:'), error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

app.post('/api/graph/connections', async (req, res) => {
  try {
    const { entity, maxHops = 2 } = req.body;
    
    if (!entity) {
      return res.status(400).json({ error: 'Entity is required' });
    }

    console.log(chalk.blue(`API: Finding connections for entity - ${entity}`));
    
    const result = await graphBuilder.findEntityConnections(entity, maxHops);
    
    res.json({
      success: true,
      result,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error(chalk.red('Graph Connections API Error:'), error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// PDF indexing endpoints
app.post('/api/index/pdfs', async (req, res) => {
  try {
    console.log(chalk.blue('API: Indexing PDFs'));
    
    const result = await pdfIndexer.indexPDFs();
    
    res.json({
      success: true,
      result: {
        documentsProcessed: result.length,
        documents: result.map(doc => ({
          fileName: doc.fileName,
          chunks: doc.chunks.length,
          entities: doc.entities.length,
          relationships: doc.relationships.length
        }))
      },
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error(chalk.red('PDF Indexing API Error:'), error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Traditional RAG search types comparison
app.post('/api/traditional-rag/compare-search-types', async (req, res) => {
  try {
    const { query, searchTypes = ['text', 'vector', 'hybrid', 'multimodal'] } = req.body;
    
    if (!query) {
      return res.status(400).json({ error: 'Query is required' });
    }

    console.log(chalk.blue(`API: Comparing search types for - ${query}`));
    
    const result = await traditionalRAG.compareSearchTypes(query, searchTypes);
    
    res.json({
      success: true,
      result,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error(chalk.red('Search Types Comparison API Error:'), error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Error handling middleware
app.use((error, req, res, next) => {
  console.error(chalk.red('Server Error:'), error);
  res.status(500).json({ 
    success: false, 
    error: 'Internal server error' 
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ 
    success: false, 
    error: 'Endpoint not found' 
  });
});

// Start server
const PORT = config.app.port || 3000;

app.listen(PORT, () => {
  console.log(chalk.green(`🚀 GraphRAG Demo Server running on port ${PORT}`));
  console.log(chalk.blue(`📖 API Documentation:`));
  console.log(chalk.gray(`  Health: GET /api/health`));
  console.log(chalk.gray(`  Config: GET /api/config`));
  console.log(chalk.gray(`  GraphRAG: POST /api/graphrag/query`));
  console.log(chalk.gray(`  Traditional RAG: POST /api/traditional-rag/query`));
  console.log(chalk.gray(`  Compare: POST /api/compare`));
  console.log(chalk.gray(`  Benchmark: POST /api/benchmark`));
  console.log(chalk.gray(`  Build Graph: POST /api/graph/build`));
  console.log(chalk.gray(`  Graph Stats: GET /api/graph/stats`));
  console.log(chalk.gray(`  Index PDFs: POST /api/index/pdfs`));
  console.log(chalk.blue(`🌐 Web Interface: http://localhost:${PORT}`));
});

export default app;
