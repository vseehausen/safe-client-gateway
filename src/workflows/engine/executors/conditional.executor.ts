import { Injectable, Logger } from '@nestjs/common';
import { WorkflowExecutionContext } from '../workflow-execution-context';
import type { ConditionalNode } from '../../schemas/workflow.schema';
import type { NodeExecutionResult } from '../node-executor';

@Injectable()
export class ConditionalExecutor {
  private readonly logger = new Logger(ConditionalExecutor.name);

  async execute(
    node: ConditionalNode,
    inputData: any,
    context: WorkflowExecutionContext,
  ): Promise<NodeExecutionResult> {
    const startTime = Date.now();

    try {
      const { condition, then: thenNode, else: elseNode } = node.config;
      
      const conditionResult = this.evaluateCondition(inputData, condition);
      
      // Set context variable for the condition result
      context.setVariable(`${node.id}_condition_result`, conditionResult);
      
      // Return the input data with condition metadata
      const result = {
        data: inputData,
        conditionResult,
        nextNode: conditionResult ? thenNode : elseNode,
      };

      return {
        data: result,
        metrics: {
          executionTime: Date.now() - startTime,
          itemsProcessed: 1,
        },
      };
    } catch (error) {
      this.logger.error(`Conditional execution failed for node ${node.id}`, error);
      throw error;
    }
  }

  validate(node: ConditionalNode): boolean {
    if (!node.config.condition) {
      throw new Error(`Conditional node ${node.id} missing condition`);
    }
    
    if (!node.config.then) {
      throw new Error(`Conditional node ${node.id} missing then node reference`);
    }
    
    return true;
  }

  private evaluateCondition(data: any, condition: any): boolean {
    const { field, operator, value } = condition;
    const dataValue = this.getNestedValue(data, field);

    switch (operator) {
      case 'eq': return dataValue === value;
      case 'ne': return dataValue !== value;
      case 'gt': return dataValue > value;
      case 'lt': return dataValue < value;
      case 'gte': return dataValue >= value;
      case 'lte': return dataValue <= value;
      case 'in': return Array.isArray(value) && value.includes(dataValue);
      case 'nin': return Array.isArray(value) && !value.includes(dataValue);
      case 'exists': return dataValue !== null && dataValue !== undefined;
      default: return false;
    }
  }

  private getNestedValue(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => {
      return current && current[key] !== undefined ? current[key] : undefined;
    }, obj);
  }
}