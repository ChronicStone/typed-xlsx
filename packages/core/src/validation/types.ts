import {
  createFormulaRefs,
  createFormulaFunctionsContext,
  createFormulaRowContext,
  type FormulaConditionValue,
  type FormulaExpr,
  type FormulaFunctions,
  type FormulaRefs,
  type FormulaScalarRowContext,
} from "../formula/expr";
import { binary, func } from "../formula/expr";
import {
  resolveValidationMessage,
  type ResolvedValidationMessage,
  type ValidationMessage,
} from "../text";

export type ValidationType = "list" | "whole" | "decimal" | "date" | "textLength" | "custom";
export type ValidationOperator =
  | "between"
  | "notBetween"
  | "equal"
  | "notEqual"
  | "greaterThan"
  | "lessThan"
  | "greaterThanOrEqual"
  | "lessThanOrEqual";

export interface ValidationRule<
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
> {
  type: ValidationType;
  operator?: ValidationOperator;
  formula1?: string | number | Date | FormulaExpr<TColumnId, TGroupId>;
  formula2?: string | number | Date | FormulaExpr<TColumnId, TGroupId>;
  source?: ReadonlyArray<string | number>;
  allowBlank?: boolean;
  showDropDown?: boolean;
  prompt?: ValidationMessage<TTextContext> | string;
  error?: ValidationMessage<TTextContext> | string;
}

export interface ResolvedValidationRule<
  TColumnId extends string = string,
  TGroupId extends string = string,
> extends Omit<ValidationRule<TColumnId, TGroupId>, "prompt" | "error"> {
  prompt?: ResolvedValidationMessage;
  error?: ResolvedValidationMessage;
}

/** Options every complete rule takes, whatever its kind. */
export interface ValidationRuleBuilder<
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
> {
  /** Accept empty cells. */
  allowBlank(value?: boolean): this;
  /** The input message Excel shows when the cell is selected. */
  prompt(message: string | ValidationMessage<TTextContext>): this;
  /** The message Excel shows when a value is rejected. */
  error(message: string | ValidationMessage<TTextContext>): this;
  done(): ValidationRule<TColumnId, TGroupId, TTextContext>;
}

/** A list rule: `validation.list([...])`. */
export interface ValidationListBuilder<
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
> extends ValidationRuleBuilder<TColumnId, TGroupId, TTextContext> {
  /** Show the in-cell dropdown arrow (the default). `false` hides it but still checks values. */
  showDropDown(value?: boolean): this;
}

/**
 * A number, date or text-length rule waiting for its comparison:
 * `validation.integer().between(1, 10)`. The comparison completes the rule.
 */
export interface ValidationComparisonBuilder<
  TValue,
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
> {
  between(min: TValue, max: TValue): ValidationRuleBuilder<TColumnId, TGroupId, TTextContext>;
  notBetween(min: TValue, max: TValue): ValidationRuleBuilder<TColumnId, TGroupId, TTextContext>;
  eq(value: TValue): ValidationRuleBuilder<TColumnId, TGroupId, TTextContext>;
  neq(value: TValue): ValidationRuleBuilder<TColumnId, TGroupId, TTextContext>;
  gt(value: TValue): ValidationRuleBuilder<TColumnId, TGroupId, TTextContext>;
  gte(value: TValue): ValidationRuleBuilder<TColumnId, TGroupId, TTextContext>;
  lt(value: TValue): ValidationRuleBuilder<TColumnId, TGroupId, TTextContext>;
  lte(value: TValue): ValidationRuleBuilder<TColumnId, TGroupId, TTextContext>;
}

/** The value a date rule compares with: a `Date`, an Excel serial number, or a date text. */
export type ValidationDateValue = Date | number | string;

/** The start of a validation rule: pick its kind. Each kind returns a builder with only its own methods. */
export interface ValidationBuilder<
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
> {
  list(
    values: ReadonlyArray<string | number>,
  ): ValidationListBuilder<TColumnId, TGroupId, TTextContext>;
  integer(): ValidationComparisonBuilder<number, TColumnId, TGroupId, TTextContext>;
  decimal(): ValidationComparisonBuilder<number, TColumnId, TGroupId, TTextContext>;
  date(): ValidationComparisonBuilder<ValidationDateValue, TColumnId, TGroupId, TTextContext>;
  textLength(): ValidationComparisonBuilder<number, TColumnId, TGroupId, TTextContext>;
  custom(
    condition: (context: {
      row: FormulaScalarRowContext<TColumnId, TGroupId>;
      refs: FormulaRefs<TColumnId, TGroupId, never>;
      fx: FormulaFunctions<TColumnId, TGroupId>;
    }) => FormulaConditionValue<TColumnId, TGroupId>,
  ): ValidationRuleBuilder<TColumnId, TGroupId, TTextContext>;
}

export type ValidationInput<
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
> =
  | ValidationRule<TColumnId, TGroupId, TTextContext>
  | ((
      builder: ValidationBuilder<TColumnId, TGroupId, TTextContext>,
    ) => ValidationRuleBuilder<TColumnId, TGroupId, TTextContext>);

type AnyValue = string | number | Date;

/** One object behind every stage; the stage interfaces decide which methods TypeScript offers. */
class ValidationBuilderImpl<
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
> {
  private rule: ValidationRule<TColumnId, TGroupId, TTextContext> = { type: "custom" };

  list(values: ReadonlyArray<string | number>) {
    this.rule.type = "list";
    this.rule.source = [...values];
    return this;
  }

  integer() {
    this.rule.type = "whole";
    return this;
  }

  decimal() {
    this.rule.type = "decimal";
    return this;
  }

  date() {
    this.rule.type = "date";
    return this;
  }

  textLength() {
    this.rule.type = "textLength";
    return this;
  }

  custom(
    condition: (context: {
      row: FormulaScalarRowContext<TColumnId, TGroupId>;
      refs: FormulaRefs<TColumnId, TGroupId, never>;
      fx: FormulaFunctions<TColumnId, TGroupId>;
    }) => FormulaConditionValue<TColumnId, TGroupId>,
  ) {
    this.rule.type = "custom";
    const resolvedCondition = condition({
      row: createFormulaRowContext<TColumnId, TGroupId>() as FormulaScalarRowContext<
        TColumnId,
        TGroupId
      >,
      refs: createFormulaRefs<TColumnId, TGroupId, never>(),
      fx: createFormulaFunctionsContext<TColumnId, TGroupId>(),
    });
    this.rule.formula1 = toConditionExpr(resolvedCondition);
    return this;
  }

  private compare(operator: ValidationOperator, first: AnyValue, second?: AnyValue) {
    this.rule.operator = operator;
    this.rule.formula1 = first;
    if (second !== undefined) this.rule.formula2 = second;
    return this;
  }

  between(min: AnyValue, max: AnyValue) {
    return this.compare("between", min, max);
  }

  notBetween(min: AnyValue, max: AnyValue) {
    return this.compare("notBetween", min, max);
  }

  eq(value: AnyValue) {
    return this.compare("equal", value);
  }

  neq(value: AnyValue) {
    return this.compare("notEqual", value);
  }

  gt(value: AnyValue) {
    return this.compare("greaterThan", value);
  }

  gte(value: AnyValue) {
    return this.compare("greaterThanOrEqual", value);
  }

  lt(value: AnyValue) {
    return this.compare("lessThan", value);
  }

  lte(value: AnyValue) {
    return this.compare("lessThanOrEqual", value);
  }

  allowBlank(value = true) {
    this.rule.allowBlank = value;
    return this;
  }

  showDropDown(value = true) {
    this.rule.showDropDown = value;
    return this;
  }

  prompt(message: string | ValidationMessage<TTextContext>) {
    this.rule.prompt = message;
    return this;
  }

  error(message: string | ValidationMessage<TTextContext>) {
    this.rule.error = message;
    return this;
  }

  done() {
    return { ...this.rule };
  }
}

export function validation<
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
>() {
  return new ValidationBuilderImpl<TColumnId, TGroupId, TTextContext>() as ValidationBuilder<
    TColumnId,
    TGroupId,
    TTextContext
  >;
}

export function normalizeValidationInput<
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
>(
  input?: ValidationInput<TColumnId, TGroupId, TTextContext>,
): ValidationRule<TColumnId, TGroupId, TTextContext> | undefined {
  if (!input) {
    return undefined;
  }

  const rule =
    typeof input === "function"
      ? input(validation<TColumnId, TGroupId, TTextContext>()).done()
      : input;

  return { ...rule };
}

export function resolveValidationRule<
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
>(
  rule: ValidationRule<TColumnId, TGroupId, TTextContext>,
  context: TTextContext,
): ResolvedValidationRule<TColumnId, TGroupId> {
  return {
    ...rule,
    prompt: resolveValidationMessage(rule.prompt, context),
    error: resolveValidationMessage(rule.error, context),
  };
}

function toConditionExpr<TColumnId extends string, TGroupId extends string>(
  value: FormulaConditionValue<TColumnId, TGroupId>,
): FormulaExpr<TColumnId, TGroupId> {
  if (typeof value === "object" && value !== null && "toExpr" in value) {
    return value.toExpr();
  }

  if (value.kind === "binary") {
    return binary(value.left, value.op, value.right);
  }

  if (value.kind === "function") {
    return func(value.name, value.args);
  }

  return value;
}
