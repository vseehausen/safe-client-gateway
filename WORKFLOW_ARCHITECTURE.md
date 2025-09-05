# Flow Based Programming Workflow Architecture

## Overview

This document describes the massive refactoring of the Safe Client Gateway from a traditional NestJS service-based architecture to a **declarative, config-driven Flow Based Programming (FBP) system**.

The new architecture eliminates boilerplate code by encoding data sources, transformations, caching, and API responses as configuration files rather than code.

## Key Benefits

- **Declarative**: Everything is configuration, not code
- **No Boilerplate**: Zero NestJS controllers, services, or repositories for new endpoints
- **Visual Workflows**: Data flows can be visualized and understood as graphs
- **Hot Reloadable**: Configurations can be reloaded without restarting the application
- **Highly Cacheable**: Built-in caching at every node level
- **Testable**: Each node type is independently testable
- **Metrics Built-in**: Automatic performance monitoring and metrics collection
- **Error Handling**: Comprehensive error handling with retry mechanisms

## Architecture Components

### 1. Workflow Engine (`src/workflows/engine/`)

The core FBP engine that executes workflows:

- **WorkflowEngine**: Main orchestrator for workflow execution
- **NodeExecutor**: Dispatches execution to specific node type executors
- **WorkflowExecutionContext**: Maintains state during workflow execution
- **WorkflowMetrics**: Collects and aggregates execution metrics

### 2. Node Executors (`src/workflows/engine/executors/`)

Individual executors for each node type:

- **DataSourceExecutor**: HTTP requests to external APIs with caching
- **TransformExecutor**: Data transformation (map, filter, sort, group, flatten)
- **AggregateExecutor**: Data aggregation (merge, sum, average, min, max)
- **FilterExecutor**: Data filtering with complex conditions
- **CacheExecutor**: Explicit caching operations
- **MergeExecutor**: Combining multiple data streams
- **SplitExecutor**: Branching data flow based on conditions
- **ConditionalExecutor**: If/then/else logic in workflows

### 3. Configuration Management (`src/workflows/services/`)

Services for loading and managing workflow configurations:

- **WorkflowConfigService**: Loads workflows and endpoints from JSON files
- **WorkflowRegistrationService**: Validates and registers workflows with the engine

### 4. Controllers (`src/workflows/controllers/`)

- **WorkflowController**: Management API for workflows (list, execute, metrics)
- **ConfigDrivenController**: Handles all configured API endpoints automatically

## Configuration Schema

### Workflow Definition

Workflows are defined in JSON files with this structure:

```json
{
  "id": "my-workflow",
  "name": "My Workflow",
  "description": "Description of what this workflow does",
  "version": "1.0.0",
  "input": {
    "parameters": [
      {
        "name": "chainId",
        "type": "string", 
        "required": true
      }
    ]
  },
  "output": {
    "schema": "MyResponseSchema"
  },
  "nodes": [
    {
      "id": "fetch-data",
      "type": "datasource",
      "name": "Fetch Data from API",
      "config": {
        "provider": "external-api",
        "endpoint": "https://api.example.com/data/{chainId}",
        "method": "GET",
        "params": {
          "dynamic": {
            "chainId": "params.chainId"
          }
        },
        "timeout": 10000,
        "retries": 3
      },
      "cache": {
        "enabled": true,
        "ttl": 300,
        "key": "data:${params.chainId}",
        "strategy": "cache-first"
      }
    },
    {
      "id": "transform-data", 
      "type": "transform",
      "name": "Transform Data",
      "config": {
        "operations": [
          {
            "type": "map",
            "config": {
              "mapping": {
                "id": { "field": "id" },
                "value": { "field": "amount" },
                "formatted": {
                  "field": "amount",
                  "transform": { "type": "format", "decimals": 2 }
                }
              }
            }
          }
        ]
      }
    }
  ],
  "connections": [
    {
      "from": "fetch-data",
      "to": "transform-data"
    }
  ],
  "entryPoint": "fetch-data",
  "exitPoints": ["transform-data"],
  "config": {
    "timeout": 30000,
    "parallel": false,
    "errorHandling": "fail-fast",
    "metrics": true
  }
}
```

### Endpoint Configuration

API endpoints are configured separately:

```json
[
  {
    "path": "/v1/chains/:chainId/data",
    "method": "GET",
    "workflowId": "my-workflow",
    "validation": {
      "params": {
        "chainId": "string"
      },
      "query": {
        "format": "string-optional"
      }
    },
    "cache": {
      "enabled": true,
      "ttl": 300,
      "headers": ["cache-control"]
    },
    "rateLimit": {
      "max": 100,
      "window": 60,
      "keyGenerator": "ip"
    }
  }
]
```

## Node Types

### DataSource Nodes

Make HTTP requests to external APIs:

```json
{
  "id": "api-call",
  "type": "datasource", 
  "config": {
    "provider": "zerion",
    "endpoint": "https://api.zerion.io/v1/wallets/{address}/positions",
    "method": "GET",
    "headers": {
      "Authorization": "Basic ${API_KEY}"
    },
    "params": {
      "static": {
        "sort": "value"
      },
      "dynamic": {
        "address": "params.safeAddress",
        "currency": "params.fiatCode"
      }
    },
    "timeout": 15000,
    "retries": 3,
    "backoff": 1000
  },
  "cache": {
    "enabled": true,
    "ttl": 300,
    "key": "api:${params.address}:${params.currency}",
    "strategy": "cache-first"
  }
}
```

### Transform Nodes

Transform data through various operations:

```json
{
  "id": "transform-balances",
  "type": "transform",
  "config": {
    "operations": [
      {
        "type": "map",
        "config": {
          "mapping": {
            "tokenInfo": {
              "type": {
                "field": "tokenAddress",
                "transform": {
                  "type": "conditional",
                  "condition": "value === null",
                  "then": "NATIVE_TOKEN",
                  "else": "ERC20"
                }
              },
              "address": {
                "field": "tokenAddress",
                "transform": { "type": "default", "value": "0x000..." }
              },
              "symbol": "token.symbol",
              "decimals": "token.decimals"
            },
            "balance": "balance",
            "fiatBalance": {
              "field": "fiatBalance", 
              "transform": { "type": "default", "value": "0" }
            }
          }
        }
      },
      {
        "type": "filter",
        "config": {
          "conditions": [
            { "field": "fiatBalance", "operator": "gt", "value": 0 }
          ]
        }
      },
      {
        "type": "sort",
        "config": {
          "fields": "fiatBalance",
          "orders": "desc"
        }
      }
    ]
  }
}
```

### Filter Nodes

Filter data based on conditions:

```json
{
  "id": "filter-trusted",
  "type": "filter",
  "config": {
    "conditions": [
      { "field": "token.trusted", "operator": "eq", "value": true },
      { "field": "fiatBalance", "operator": "gt", "value": 0 }
    ],
    "logic": "and"
  }
}
```

### Aggregate Nodes

Combine and aggregate data:

```json
{
  "id": "calculate-totals",
  "type": "aggregate", 
  "config": {
    "strategy": "sum",
    "fields": ["fiatBalance"]
  }
}
```

### Conditional Nodes

Implement branching logic:

```json
{
  "id": "provider-selection",
  "type": "conditional",
  "config": {
    "condition": {
      "field": "input.chainId",
      "operator": "in", 
      "value": ["1", "137", "100"]
    },
    "then": "zerion-provider",
    "else": "safe-api-provider"
  }
}
```

## Migration Example: Balances Endpoint

### Before (Traditional NestJS)

```typescript
@Controller('balances')
export class BalancesController {
  constructor(private readonly balancesService: BalancesService) {}

  @Get('chains/:chainId/safes/:safeAddress/balances/:fiatCode')
  async getBalances(
    @Param('chainId') chainId: string,
    @Param('safeAddress') safeAddress: Address,
    @Param('fiatCode') fiatCode: string,
    @Query('trusted') trusted: boolean = false,
    @Query('exclude_spam') excludeSpam: boolean = true,
  ): Promise<Balances> {
    return this.balancesService.getBalances({
      chainId,
      safeAddress, 
      fiatCode,
      trusted,
      excludeSpam,
    });
  }
}

@Injectable()
export class BalancesService {
  constructor(
    @Inject(IBalancesRepository) private readonly balancesRepository: IBalancesRepository,
    @Inject(IChainsRepository) private readonly chainsRepository: IChainsRepository,
  ) {}

  async getBalances(args: GetBalancesArgs): Promise<Balances> {
    const chain = await this.chainsRepository.getChain(args.chainId);
    const domainBalances = await this.balancesRepository.getBalances({
      ...args,
      chain,
    });
    const balances = domainBalances.map(balance => this._mapBalance(balance, chain.nativeCurrency));
    const fiatTotal = balances
      .filter(b => b.fiatBalance !== null)
      .reduce((acc, b) => acc + Number(b.fiatBalance), 0);

    return {
      fiatTotal: getNumberString(fiatTotal),
      items: orderBy(balances, b => Number(b.fiatBalance), 'desc'),
    };
  }

  private _mapBalance(balance: DomainBalance, nativeCurrency: NativeCurrency): Balance {
    // ... 40+ lines of transformation logic
  }
}
```

### After (Config-Driven)

**`src/workflows/configs/balances.workflow.json`** (see file for full configuration)

**`src/workflows/configs/balances.endpoints.json`**:
```json
[
  {
    "path": "/v1/chains/:chainId/safes/:safeAddress/balances/:fiatCode",
    "method": "GET", 
    "workflowId": "balances-workflow",
    "validation": {
      "params": {
        "chainId": "string",
        "safeAddress": "string",
        "fiatCode": "string"
      },
      "query": {
        "trusted": "boolean-optional",
        "exclude_spam": "boolean-optional"
      }
    },
    "cache": {
      "enabled": true,
      "ttl": 300
    }
  }
]
```

**Result**: 200+ lines of TypeScript code replaced with 150 lines of JSON configuration.

## How It Works

1. **Startup**: The `WorkflowConfigService` loads all `.workflow.json` and `.endpoints.json` files
2. **Registration**: The `WorkflowRegistrationService` validates and registers workflows with the engine
3. **Request Handling**: The `ConfigDrivenController` catches all HTTP requests and looks up endpoint configuration
4. **Execution**: The `WorkflowEngine` executes the configured workflow using the FBP approach
5. **Response**: Results are returned with proper caching headers and error handling

## Development Workflow

### Adding a New API Endpoint

1. **Create Workflow Configuration** (`src/workflows/configs/my-feature.workflow.json`)
2. **Create Endpoint Configuration** (`src/workflows/configs/my-feature.endpoints.json`) 
3. **Restart Application** (or call `/workflows/reload`)
4. **Test Endpoint** - it's immediately available

### No Code Required

- No controllers to write
- No services to implement  
- No repositories to create
- No dependency injection to configure
- No module imports/exports

### Testing Strategy

- **Unit Tests**: Test individual node executors  
- **Integration Tests**: Test complete workflows
- **Configuration Tests**: Validate workflow configurations
- **Performance Tests**: Monitor execution metrics

## Configuration Directory Structure

```
src/workflows/configs/
├── api.config.json           # Global API configuration
├── balances.workflow.json    # Balances workflow definition
├── balances.endpoints.json   # Balances API endpoints
├── positions.workflow.json   # Positions workflow definition  
├── positions.endpoints.json  # Positions API endpoints
├── transactions.workflow.json
├── transactions.endpoints.json
└── ...
```

## Monitoring and Metrics

Built-in metrics for every workflow execution:

- **Execution Time**: Total workflow execution time
- **Node Execution**: Individual node execution times
- **Cache Performance**: Hit/miss rates for each cached node
- **Error Rates**: Success/failure rates per workflow
- **Throughput**: Requests per second per endpoint

Access metrics via:
- `GET /workflows/stats` - Overall statistics
- `GET /workflows/{workflowId}/metrics` - Workflow-specific metrics

## Error Handling

- **Node-Level**: Each node executor handles its own errors
- **Workflow-Level**: Configurable error handling (fail-fast, continue, retry)
- **HTTP-Level**: Proper HTTP status codes and error responses
- **Monitoring**: All errors are logged with full context

## Caching Strategy

Multi-level caching:

1. **Node-Level**: Each datasource node can have independent caching
2. **Workflow-Level**: Entire workflow results can be cached
3. **HTTP-Level**: Standard HTTP caching headers  
4. **Redis Backend**: All caching uses existing Redis infrastructure

## Migration Path

To migrate existing endpoints:

1. **Identify Data Flow**: Map current service → repository → external API calls
2. **Create Workflow**: Define nodes for each step (datasource, transform, aggregate)
3. **Configure Endpoint**: Map HTTP endpoint to workflow
4. **Test & Validate**: Ensure output matches existing endpoint
5. **Deploy**: Hot-reload configuration
6. **Remove Old Code**: Delete traditional controllers/services (optional)

## Performance Considerations

- **Parallel Execution**: Nodes can execute in parallel where dependencies allow
- **Streaming**: Large datasets can be processed in streams
- **Caching**: Aggressive caching at multiple levels reduces external API calls
- **Connection Pooling**: HTTP connections are pooled and reused
- **Circuit Breakers**: Failed external services don't cascade

## Security

- **Input Validation**: Zod schema validation for all inputs
- **Rate Limiting**: Per-endpoint rate limiting configuration
- **Authentication**: Standard JWT/SIWE authentication still applies
- **API Keys**: External API keys managed through environment variables
- **CORS**: Standard CORS handling

This architecture transformation eliminates the traditional NestJS boilerplate while maintaining all existing functionality and adding powerful new capabilities for data flow visualization, hot configuration reloading, and comprehensive monitoring.