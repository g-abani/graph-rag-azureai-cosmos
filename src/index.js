import { validateConfig } from './config/index.js';
import chalk from 'chalk';

async function main() {
  try {
    console.log(chalk.blue('🚀 Starting GraphRAG vs Traditional RAG Demo'));
    console.log(chalk.gray('━'.repeat(60)));
    
    // Validate configuration
    console.log(chalk.blue('📋 Validating configuration...'));
    validateConfig();
    console.log(chalk.green('✓ Configuration is valid'));
    
    // Start the API server
    console.log(chalk.blue('🌐 Starting API server...'));
    await import('./api/server.js');
    
  } catch (error) {
    console.error(chalk.red('❌ Failed to start application:'), error.message);
    console.log(chalk.yellow('\n💡 Make sure to:'));
    console.log(chalk.gray('1. Copy config.example.env to .env'));
    console.log(chalk.gray('2. Fill in your Azure credentials'));
    console.log(chalk.gray('3. Ensure your Azure services are properly configured'));
    process.exit(1);
  }
}

main();
