import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { ConfigModule } from '@nestjs/config';

// Engine
import { WorkflowEngine } from './engine/workflow-engine';
import { NodeExecutor } from './engine/node-executor';
import { WorkflowMetrics } from './engine/workflow-metrics';

// Executors
import { DataSourceExecutor } from './engine/executors/datasource.executor';
import { TransformExecutor } from './engine/executors/transform.executor';
import { AggregateExecutor } from './engine/executors/aggregate.executor';
import { FilterExecutor } from './engine/executors/filter.executor';
import { CacheExecutor } from './engine/executors/cache.executor';
import { MergeExecutor } from './engine/executors/merge.executor';
import { SplitExecutor } from './engine/executors/split.executor';
import { ConditionalExecutor } from './engine/executors/conditional.executor';

// Controllers and Services
import { WorkflowController } from './controllers/workflow.controller';
import { ConfigDrivenController } from './controllers/config-driven.controller';
import { WorkflowConfigService } from './services/workflow-config.service';
import { WorkflowRegistrationService } from './services/workflow-registration.service';

// Import existing cache module
import { CacheModule } from '@/datasources/cache/cache.module';

@Module({
  imports: [
    HttpModule.register({
      timeout: 30000,
      maxRedirects: 3,
    }),
    ConfigModule,
    CacheModule,
  ],
  providers: [
    // Core engine components
    WorkflowEngine,
    NodeExecutor,
    WorkflowMetrics,
    
    // Node executors
    DataSourceExecutor,
    TransformExecutor,
    AggregateExecutor,
    FilterExecutor,
    CacheExecutor,
    MergeExecutor,
    SplitExecutor,
    ConditionalExecutor,
    
    // Services
    WorkflowConfigService,
    WorkflowRegistrationService,
  ],
  controllers: [
    WorkflowController,
    ConfigDrivenController,
  ],
  exports: [
    WorkflowEngine,
    WorkflowConfigService,
    WorkflowRegistrationService,
  ],
})
export class WorkflowModule {}