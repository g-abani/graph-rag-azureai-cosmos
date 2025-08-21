# GraphRAG vs Traditional RAG Demo

A comprehensive Node.js application comparing GraphRAG (knowledge graph-based) with traditional/multimodal RAG using Azure OpenAI, Azure Cosmos DB (Gremlin API), and Azure AI Search.

## 🚀 Features

- **GraphRAG Implementation**: Knowledge graph-based retrieval using Azure Cosmos DB Gremlin API
- **Traditional RAG**: Multiple search types (text, vector, hybrid, multimodal) using Azure AI Search
- **PDF Indexing**: Automatic PDF processing with entity extraction and relationship mapping
- **Real-time Comparison**: Side-by-side comparison of both approaches
- **Web Interface**: Modern, responsive web UI for testing and demonstration
- **Comprehensive APIs**: RESTful endpoints for all functionality
- **Performance Benchmarking**: Built-in performance testing and metrics

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Web Interface                            │
├─────────────────────────────────────────────────────────────┤
│                    Express.js API                           │
├─────────────────────┬───────────────────────────────────────┤
│     GraphRAG        │       Traditional RAG                 │
├─────────────────────┼───────────────────────────────────────┤
│  Entity Extraction  │     Semantic Search                   │
│  Graph Traversal    │     Vector Search                     │
│  Context Expansion  │     Hybrid Search                     │
│                     │     Multimodal Search                 │
├─────────────────────┼───────────────────────────────────────┤
│  Azure Cosmos DB    │     Azure AI Search                   │
│  (Gremlin API)      │     (Multimodal Index)               │
├─────────────────────┴───────────────────────────────────────┤
│              Azure OpenAI (GPT + Embeddings)                │
├─────────────────────────────────────────────────────────────┤
│                    PDF Processing                           │
│              /Users/abani/code/python/utility/pdf_dump/new  │
└─────────────────────────────────────────────────────────────┘
```

## 📋 Prerequisites

### Azure Services Required

1. **Azure OpenAI Service**
   - GPT model deployment (e.g., gpt-35-turbo or gpt-4)
   - Text embedding model deployment (e.g., text-embedding-ada-002)

2. **Azure Cosmos DB**
   - Account with Gremlin API enabled
   - Database and container created

3. **Azure AI Search**
   - Search service with existing multimodal index
   - Index should contain your document data

### Local Requirements

- Node.js 18+ and npm
- PDF files in `/Users/abani/code/python/utility/pdf_dump/new`

## 🛠️ Installation

1. **Clone and install dependencies**:
```bash
cd /Users/abani/code/nodejs/graph-rag
npm install
```

2. **Configure environment**:
```bash
cp config.example.env .env
```

3. **Edit `.env` with your Azure credentials**:
```env
# Azure OpenAI Configuration
AZURE_OPENAI_ENDPOINT=https://your-openai-resource.openai.azure.com/
AZURE_OPENAI_API_KEY=your-api-key
AZURE_OPENAI_DEPLOYMENT_NAME=your-gpt-deployment
AZURE_OPENAI_EMBEDDING_DEPLOYMENT=your-embedding-deployment

# Azure Cosmos DB Gremlin Configuration
COSMOS_ENDPOINT=wss://your-cosmos-account.gremlin.cosmos.azure.com:443/
COSMOS_KEY=your-cosmos-key
COSMOS_DATABASE=knowledge-graph
COSMOS_COLLECTION=entities

# Azure AI Search Configuration
AZURE_SEARCH_ENDPOINT=https://your-search-service.search.windows.net
AZURE_SEARCH_API_KEY=your-search-api-key
AZURE_SEARCH_INDEX_NAME=your-multimodal-index
```

## 🚀 Usage

### Start the Application

```bash
npm start
```

The web interface will be available at: `http://localhost:3000`

### CLI Commands

**Index PDFs**:
```bash
npm run index
```

**Build Knowledge Graph**:
```bash
npm run build-graph
```

**Run Comparison Demo**:
```bash
npm run demo
```

### Available Scripts

- `npm start` - Start the web server
- `npm run dev` - Start with auto-reload
- `npm run index` - Index PDF documents
- `npm run build-graph` - Build knowledge graph
- `npm run demo` - Run comparison demo

## 🔧 API Endpoints

### Core Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Health check |
| GET | `/api/config` | Configuration status |
| POST | `/api/compare` | Compare both RAG approaches |
| POST | `/api/graphrag/query` | GraphRAG query only |
| POST | `/api/traditional-rag/query` | Traditional RAG query only |
| POST | `/api/benchmark` | Run performance benchmark |

### Graph Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/graph/build` | Build knowledge graph |
| GET | `/api/graph/stats` | Get graph statistics |
| POST | `/api/graph/connections` | Find entity connections |

### Data Processing

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/index/pdfs` | Index PDF documents |
| POST | `/api/traditional-rag/compare-search-types` | Compare search types |

### Example Requests

**Compare both approaches**:
```bash
curl -X POST http://localhost:3000/api/compare \
  -H "Content-Type: application/json" \
  -d '{"query": "What are the main topics in the documents?"}'
```

**GraphRAG query**:
```bash
curl -X POST http://localhost:3000/api/graphrag/query \
  -H "Content-Type: application/json" \
  -d '{
    "query": "How are entities related?",
    "options": {
      "maxHops": 2,
      "expansionStrategy": "adaptive"
    }
  }'
```

**Traditional RAG query**:
```bash
curl -X POST http://localhost:3000/api/traditional-rag/query \
  -H "Content-Type: application/json" \
  -d '{
    "query": "What technologies are mentioned?",
    "options": {
      "searchType": "multimodal",
      "top": 5
    }
  }'
```

## 🔍 GraphRAG vs Traditional RAG

### GraphRAG Advantages

- **Entity Relationship Awareness**: Understands connections between entities
- **Context Expansion**: Uses graph traversal to find related information
- **Complex Query Understanding**: Better at handling multi-hop reasoning
- **Knowledge Discovery**: Can find indirect relationships and connections

### Traditional RAG Advantages

- **Speed**: Faster retrieval with optimized indexing
- **Multimodal Support**: Handles text and image content seamlessly
- **Scalability**: Efficient with large document collections
- **Proven Technology**: Mature search capabilities

### Use Cases

**Choose GraphRAG when**:
- Questions require understanding entity relationships
- Need to find indirect connections
- Complex reasoning across multiple documents
- Domain requires knowledge graph representation

**Choose Traditional RAG when**:
- Need fast, straightforward information retrieval
- Working with multimodal content
- Large-scale document collections
- Standard Q&A scenarios

## 📊 Performance Metrics

The application tracks and compares:

- **Response Time**: Query processing speed
- **Result Quality**: Relevance and completeness
- **Context Utilization**: How much context is used
- **Entity Coverage**: Number of entities and relationships found
- **Success Rate**: Query completion percentage

## 🗂️ Project Structure

```
graph-rag/
├── src/
│   ├── api/              # Express.js API server
│   ├── config/           # Configuration management
│   ├── demo/             # Comparison demonstrations
│   ├── graph/            # Cosmos DB Gremlin operations
│   ├── indexer/          # PDF processing and indexing
│   ├── rag/              # RAG implementations
│   └── search/           # Azure AI Search client
├── public/               # Web interface
├── package.json          # Dependencies and scripts
├── config.example.env    # Environment template
└── README.md            # This file
```

## 🔧 Configuration Options

### GraphRAG Options

- `maxHops`: Maximum graph traversal depth (default: 2)
- `maxEntities`: Maximum entities to expand (default: 10)
- `expansionStrategy`: "breadth", "depth", or "adaptive"
- `includeRelatedEntities`: Include entity relationships

### Traditional RAG Options

- `searchType`: "text", "vector", "hybrid", or "multimodal"
- `top`: Number of results to retrieve (default: 5)
- `includeImages`: Include image content in search
- `useSemanticSearch`: Enable semantic ranking

## 🐛 Troubleshooting

### Common Issues

1. **Configuration Errors**
   - Verify all Azure credentials are correct
   - Check service endpoints and API keys
   - Ensure proper permissions on Azure resources

2. **Graph Building Fails**
   - Check Cosmos DB Gremlin API is enabled
   - Verify database and container exist
   - Check network connectivity

3. **Search Not Working**
   - Verify Azure AI Search index exists
   - Check index schema matches expected fields
   - Ensure search service is accessible

4. **PDF Indexing Issues**
   - Check PDF directory path exists
   - Verify PDF files are readable
   - Monitor for memory issues with large PDFs

### Debug Mode

Set `LOG_LEVEL=debug` in your `.env` file for detailed logging.

## 📚 References

- [Azure OpenAI Documentation](https://docs.microsoft.com/azure/cognitive-services/openai/)
- [Azure Cosmos DB Gremlin API](https://docs.microsoft.com/azure/cosmos-db/gremlin/)
- [Azure AI Search](https://docs.microsoft.com/azure/search/)
- [GraphRAG Concepts](https://microsoft.github.io/graphrag/)

## 📄 License

MIT License - see LICENSE file for details.

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

---

**Built with ❤️ using Node.js, Azure AI Services, and modern web technologies.**
