import { Injectable, Logger } from '@nestjs/common';
import { WorkflowExecutionContext } from '../workflow-execution-context';
import type { TransformNode } from '../../schemas/workflow.schema';
import type { NodeExecutionResult } from '../node-executor';
import orderBy from 'lodash/orderBy';
import groupBy from 'lodash/groupBy';
import pick from 'lodash/pick';
import omit from 'lodash/omit';
import flatten from 'lodash/flatten';

interface TransformOperation {
  type: 'map' | 'filter' | 'sort' | 'group' | 'flatten' | 'pick' | 'omit';
  config: Record<string, any>;
}

@Injectable()
export class TransformExecutor {
  private readonly logger = new Logger(TransformExecutor.name);

  async execute(
    node: TransformNode,
    inputData: any,
    context: WorkflowExecutionContext,
  ): Promise<NodeExecutionResult> {
    const startTime = Date.now();
    let data = inputData;
    let itemsProcessed = 0;

    try {
      this.logger.debug(`Executing ${node.config.operations.length} transform operations`);

      // Apply each transform operation in sequence
      for (const operation of node.config.operations) {
        data = await this.executeOperation(operation, data, context);
        
        // Count items for metrics
        if (Array.isArray(data)) {
          itemsProcessed = data.length;
        } else if (data && typeof data === 'object') {
          itemsProcessed = Object.keys(data).length;
        } else {
          itemsProcessed = 1;
        }
      }

      return {
        data,
        metrics: {
          executionTime: Date.now() - startTime,
          itemsProcessed,
          bytesProcessed: JSON.stringify(data).length,
        },
      };

    } catch (error) {
      this.logger.error(`Transform execution failed for node ${node.id}`, error);
      throw error;
    }
  }

  validate(node: TransformNode): boolean {
    if (!node.config.operations || node.config.operations.length === 0) {
      throw new Error(`Transform node ${node.id} has no operations configured`);
    }

    // Validate each operation
    for (const operation of node.config.operations) {
      if (!this.isValidOperationType(operation.type)) {
        throw new Error(`Transform node ${node.id} has invalid operation type: ${operation.type}`);
      }
    }

    return true;
  }

  private async executeOperation(
    operation: TransformOperation,
    data: any,
    context: WorkflowExecutionContext,
  ): Promise<any> {
    switch (operation.type) {
      case 'map':
        return this.executeMapOperation(operation, data, context);
      
      case 'filter':
        return this.executeFilterOperation(operation, data, context);
      
      case 'sort':
        return this.executeSortOperation(operation, data, context);
      
      case 'group':
        return this.executeGroupOperation(operation, data, context);
      
      case 'flatten':
        return this.executeFlattenOperation(operation, data, context);
      
      case 'pick':
        return this.executePickOperation(operation, data, context);
      
      case 'omit':
        return this.executeOmitOperation(operation, data, context);
      
      default:
        throw new Error(`Unsupported transform operation: ${operation.type}`);
    }
  }

  private executeMapOperation(
    operation: TransformOperation,
    data: any,
    context: WorkflowExecutionContext,
  ): any {
    const { mapping } = operation.config;
    
    if (!mapping) {
      throw new Error('Map operation requires mapping configuration');
    }

    if (Array.isArray(data)) {
      return data.map(item => this.mapObject(item, mapping, context));
    } else if (data && typeof data === 'object') {
      return this.mapObject(data, mapping, context);
    }
    
    return data;
  }

  private executeFilterOperation(
    operation: TransformOperation,
    data: any,
    context: WorkflowExecutionContext,
  ): any {
    const { conditions, logic = 'and' } = operation.config;
    
    if (!Array.isArray(data)) {
      throw new Error('Filter operation requires array input');
    }

    return data.filter(item => this.evaluateConditions(item, conditions, logic, context));
  }

  private executeSortOperation(
    operation: TransformOperation,
    data: any,
    context: WorkflowExecutionContext,
  ): any {
    const { fields, orders } = operation.config;
    
    if (!Array.isArray(data)) {
      throw new Error('Sort operation requires array input');
    }

    if (typeof fields === 'string') {
      return orderBy(data, [fields], [orders || 'asc']);
    } else if (Array.isArray(fields)) {
      const orderArray = Array.isArray(orders) ? orders : [orders || 'asc'];
      return orderBy(data, fields, orderArray);
    }

    return data;
  }

  private executeGroupOperation(
    operation: TransformOperation,
    data: any,
    context: WorkflowExecutionContext,
  ): any {
    const { key } = operation.config;
    
    if (!Array.isArray(data)) {
      throw new Error('Group operation requires array input');
    }

    return groupBy(data, key);
  }

  private executeFlattenOperation(
    operation: TransformOperation,
    data: any,
    context: WorkflowExecutionContext,
  ): any {
    const { depth = 1 } = operation.config;
    
    if (!Array.isArray(data)) {
      throw new Error('Flatten operation requires array input');
    }

    if (depth === 1) {
      return flatten(data);
    } else {
      // Deep flatten
      let result = data;
      for (let i = 0; i < depth; i++) {
        result = flatten(result);
      }
      return result;
    }
  }

  private executePickOperation(
    operation: TransformOperation,
    data: any,
    context: WorkflowExecutionContext,
  ): any {
    const { fields } = operation.config;
    
    if (!fields || !Array.isArray(fields)) {
      throw new Error('Pick operation requires fields array');
    }

    if (Array.isArray(data)) {
      return data.map(item => pick(item, fields));
    } else if (data && typeof data === 'object') {
      return pick(data, fields);
    }
    
    return data;
  }

  private executeOmitOperation(
    operation: TransformOperation,
    data: any,
    context: WorkflowExecutionContext,
  ): any {
    const { fields } = operation.config;
    
    if (!fields || !Array.isArray(fields)) {
      throw new Error('Omit operation requires fields array');
    }

    if (Array.isArray(data)) {
      return data.map(item => omit(item, fields));
    } else if (data && typeof data === 'object') {
      return omit(data, fields);
    }
    
    return data;
  }

  private mapObject(
    obj: any,
    mapping: Record<string, any>,
    context: WorkflowExecutionContext,
  ): any {
    const result = {};
    
    Object.entries(mapping).forEach(([newKey, config]) => {
      if (typeof config === 'string') {
        // Simple field mapping
        result[newKey] = this.getNestedValue(obj, config);
      } else if (config && typeof config === 'object') {
        if (config.field) {
          // Field mapping with transformation
          let value = this.getNestedValue(obj, config.field);
          
          if (config.transform) {
            value = this.applyTransform(value, config.transform, context);
          }
          
          result[newKey] = value;
        } else if (config.value !== undefined) {
          // Static value
          result[newKey] = config.value;
        } else if (config.template) {
          // Template string
          result[newKey] = context.resolveTemplate(config.template);
        }
      }
    });

    return result;
  }

  private applyTransform(value: any, transform: any, context: WorkflowExecutionContext): any {
    switch (transform.type) {
      case 'string':
        return String(value);
      
      case 'number':
        return Number(value);
      
      case 'boolean':
        return Boolean(value);
      
      case 'date':
        return new Date(value);
      
      case 'default':
        return value !== null && value !== undefined ? value : transform.value;
      
      case 'format':
        if (transform.format && typeof value === 'number') {
          return value.toFixed(transform.decimals || 2);
        }
        return value;
      
      default:
        return value;
    }
  }

  private evaluateConditions(
    item: any,
    conditions: any[],
    logic: 'and' | 'or',
    context: WorkflowExecutionContext,
  ): boolean {
    if (!conditions || conditions.length === 0) {
      return true;
    }

    const results = conditions.map(condition => {
      const { field, operator, value } = condition;
      const itemValue = this.getNestedValue(item, field);
      
      return this.evaluateCondition(itemValue, operator, value);
    });

    return logic === 'and' ? results.every(Boolean) : results.some(Boolean);
  }

  private evaluateCondition(itemValue: any, operator: string, conditionValue: any): boolean {
    switch (operator) {
      case 'eq':
        return itemValue === conditionValue;
      case 'ne':
        return itemValue !== conditionValue;
      case 'gt':
        return itemValue > conditionValue;
      case 'lt':
        return itemValue < conditionValue;
      case 'gte':
        return itemValue >= conditionValue;
      case 'lte':
        return itemValue <= conditionValue;
      case 'in':
        return Array.isArray(conditionValue) && conditionValue.includes(itemValue);
      case 'nin':
        return Array.isArray(conditionValue) && !conditionValue.includes(itemValue);
      case 'exists':
        return itemValue !== null && itemValue !== undefined;
      default:
        return false;
    }
  }

  private getNestedValue(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => {
      return current && current[key] !== undefined ? current[key] : undefined;
    }, obj);
  }

  private isValidOperationType(type: string): boolean {
    return ['map', 'filter', 'sort', 'group', 'flatten', 'pick', 'omit'].includes(type);
  }
}