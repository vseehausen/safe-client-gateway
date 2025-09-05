import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs/promises';
import * as path from 'path';
import { glob } from 'glob';
import type { ApiConfig, Workflow, EndpointConfig } from '../schemas/workflow.schema';
import { ApiConfigSchema, WorkflowSchema, EndpointConfigSchema } from '../schemas/workflow.schema';

@Injectable()
export class WorkflowConfigService implements OnModuleInit {
  private readonly logger = new Logger(WorkflowConfigService.name);
  private workflows = new Map<string, Workflow>();
  private endpoints = new Map<string, EndpointConfig>();
  private apiConfig?: ApiConfig;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    await this.loadWorkflowConfigs();
  }

  /**
   * Load workflow configurations from files
   */
  private async loadWorkflowConfigs(): Promise<void> {
    const configPath = this.configService.get<string>('WORKFLOW_CONFIG_PATH', 'src/workflows/configs');
    
    try {
      // Load main API configuration
      const apiConfigPath = path.join(process.cwd(), configPath, 'api.config.json');
      if (await this.fileExists(apiConfigPath)) {
        await this.loadApiConfig(apiConfigPath);
      }

      // Load individual workflow files
      const workflowPattern = path.join(process.cwd(), configPath, '**/*.workflow.json');
      const workflowFiles = await glob(workflowPattern);
      
      for (const filePath of workflowFiles) {
        await this.loadWorkflowFile(filePath);
      }

      // Load endpoint configurations
      const endpointPattern = path.join(process.cwd(), configPath, '**/*.endpoints.json');
      const endpointFiles = await glob(endpointPattern);
      
      for (const filePath of endpointFiles) {
        await this.loadEndpointFile(filePath);
      }

      this.logger.log(
        `Loaded ${this.workflows.size} workflows and ${this.endpoints.size} endpoints`
      );

    } catch (error) {
      this.logger.error('Failed to load workflow configurations', error);
      throw error;
    }
  }

  /**
   * Load API configuration file
   */
  private async loadApiConfig(filePath: string): Promise<void> {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const config = JSON.parse(content);
      
      // Validate configuration
      this.apiConfig = ApiConfigSchema.parse(config);
      
      // Register workflows from API config
      if (this.apiConfig.workflows) {
        this.apiConfig.workflows.forEach(workflow => {
          this.workflows.set(workflow.id, workflow);
        });
      }

      // Register endpoints from API config
      if (this.apiConfig.endpoints) {
        this.apiConfig.endpoints.forEach(endpoint => {
          const key = `${endpoint.method}:${endpoint.path}`;
          this.endpoints.set(key, endpoint);
        });
      }

      this.logger.log(`Loaded API configuration from ${filePath}`);
    } catch (error) {
      this.logger.error(`Failed to load API config from ${filePath}`, error);
      throw error;
    }
  }

  /**
   * Load individual workflow file
   */
  private async loadWorkflowFile(filePath: string): Promise<void> {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const workflowData = JSON.parse(content);
      
      // Validate workflow
      const workflow = WorkflowSchema.parse(workflowData);
      
      this.workflows.set(workflow.id, workflow);
      this.logger.debug(`Loaded workflow: ${workflow.id} from ${filePath}`);
    } catch (error) {
      this.logger.error(`Failed to load workflow from ${filePath}`, error);
      // Don't throw - continue loading other workflows
    }
  }

  /**
   * Load endpoint configuration file
   */
  private async loadEndpointFile(filePath: string): Promise<void> {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const endpointData = JSON.parse(content);
      
      // Handle both single endpoint and array of endpoints
      const endpoints = Array.isArray(endpointData) ? endpointData : [endpointData];
      
      for (const endpointConfig of endpoints) {
        const endpoint = EndpointConfigSchema.parse(endpointConfig);
        const key = `${endpoint.method}:${endpoint.path}`;
        this.endpoints.set(key, endpoint);
      }
      
      this.logger.debug(`Loaded ${endpoints.length} endpoints from ${filePath}`);
    } catch (error) {
      this.logger.error(`Failed to load endpoints from ${filePath}`, error);
    }
  }

  /**
   * Get a workflow by ID
   */
  getWorkflow(workflowId: string): Workflow | undefined {
    return this.workflows.get(workflowId);
  }

  /**
   * Get all workflows
   */
  getAllWorkflows(): Workflow[] {
    return Array.from(this.workflows.values());
  }

  /**
   * Get endpoint configuration
   */
  getEndpoint(method: string, path: string): EndpointConfig | undefined {
    const key = `${method.toUpperCase()}:${path}`;
    return this.endpoints.get(key);
  }

  /**
   * Get all endpoints
   */
  getAllEndpoints(): EndpointConfig[] {
    return Array.from(this.endpoints.values());
  }

  /**
   * Get API configuration
   */
  getApiConfig(): ApiConfig | undefined {
    return this.apiConfig;
  }

  /**
   * Reload configurations
   */
  async reloadConfigurations(): Promise<void> {
    this.workflows.clear();
    this.endpoints.clear();
    this.apiConfig = undefined;
    
    await this.loadWorkflowConfigs();
  }

  /**
   * Validate a workflow configuration
   */
  validateWorkflow(workflowData: any): { valid: boolean; errors: string[] } {
    try {
      WorkflowSchema.parse(workflowData);
      return { valid: true, errors: [] };
    } catch (error) {
      return {
        valid: false,
        errors: error.errors?.map((e: any) => `${e.path.join('.')}: ${e.message}`) || [error.message],
      };
    }
  }

  /**
   * Add or update a workflow at runtime
   */
  setWorkflow(workflow: Workflow): void {
    // Validate before setting
    const validation = this.validateWorkflow(workflow);
    if (!validation.valid) {
      throw new Error(`Invalid workflow: ${validation.errors.join(', ')}`);
    }
    
    this.workflows.set(workflow.id, workflow);
    this.logger.log(`Added/updated workflow: ${workflow.id}`);
  }

  /**
   * Remove a workflow
   */
  removeWorkflow(workflowId: string): boolean {
    const removed = this.workflows.delete(workflowId);
    if (removed) {
      this.logger.log(`Removed workflow: ${workflowId}`);
    }
    return removed;
  }

  /**
   * Get workflow statistics
   */
  getStatistics(): {
    totalWorkflows: number;
    totalEndpoints: number;
    workflowsByType: Record<string, number>;
  } {
    const workflowsByType: Record<string, number> = {};
    
    this.workflows.forEach(workflow => {
      workflow.nodes.forEach(node => {
        workflowsByType[node.type] = (workflowsByType[node.type] || 0) + 1;
      });
    });

    return {
      totalWorkflows: this.workflows.size,
      totalEndpoints: this.endpoints.size,
      workflowsByType,
    };
  }

  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }
}