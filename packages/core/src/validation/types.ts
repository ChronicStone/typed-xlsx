import {
  createFormulaRefs,
  createFormulaFunctionsContext,
  createFormulaRowContext,
  type FormulaConditionValue,
  type FormulaExpr,
  type FormulaFunctions,
  type FormulaRange,
  type FormulaRefs,
  type FormulaScalarRowContext,
} from "../formula/expr";
import { binary, func } from "../formula/expr";
import { createFormulaTables, type FormulaTables, type NoFormulaTables } from "../formula/tables";
import type { FormulaTableRangeExpr } from "../formula/expr";
import {
  resolveLazyText,
  resolveValidationMessage,
  type LazyText,
  type ResolvedValidationMessage,
  type ValidationMessage,
} from "../text";

export type ValidationType = "list" | "whole" | "decimal" | "date" | "textLength" | "custom";
/**
 * What Excel does with a value the rule rejects: `"stop"` refuses it (the default), `"warning"`
 * asks whether to keep it, `"information"` keeps it after a notice.
 */
export type ValidationErrorStyle = "stop" | "warning" | "information";

/** The alert of `.error()`: its style, title and text. Excel writes its own text when none is given. */
export interface ValidationErrorAlert<TContext = void> {
  style?: ValidationErrorStyle;
  title?: LazyText<TContext>;
  message?: LazyText<TContext>;
}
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
  formula1?: string | number | Date | FormulaExpr<TColumnId, TGroupId> | FormulaTableRangeExpr;
  formula2?: string | number | Date | FormulaExpr<TColumnId, TGroupId>;
  source?: ReadonlyArray<string | number>;
  allowBlank?: boolean;
  showDropDown?: boolean;
  prompt?: ValidationMessage<TTextContext> | string;
  error?: ValidationMessage<TTextContext> | ValidationErrorAlert<TTextContext> | string;
}

export interface ResolvedValidationRule<
  TColumnId extends string = string,
  TGroupId extends string = string,
> extends Omit<ValidationRule<TColumnId, TGroupId>, "prompt" | "error"> {
  prompt?: ResolvedValidationMessage;
  error?: ResolvedValidationMessage;
  errorStyle?: ValidationErrorStyle;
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
  /**
   * The alert Excel shows when a value is rejected: a text, or `{ style, title, message }`.
   * `style: "warning"` or `"information"` lets the reader keep the value; the default `"stop"`
   * refuses it.
   */
  error(
    message: string | ValidationMessage<TTextContext> | ValidationErrorAlert<TTextContext>,
  ): this;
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
  /**
   * A dropdown of `values`, or of the values of a column of another table:
   * `list(tables.categories.column("name"))`, written as a range of that column.
   */
  list(
    values: ReadonlyArray<string | number> | FormulaTableListSource,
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

/** A column of a table read with `.uses()`, as `validation.list()` takes it. */
export type FormulaTableListSource = FormulaRange<string>;

export type ValidationInput<
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
  TTables = NoFormulaTables,
> =
  | ValidationRule<TColumnId, TGroupId, TTextContext>
  | ((
      builder: ValidationBuilder<TColumnId, TGroupId, TTextContext>,
      context: {
        /** The tables the schema declared with `.uses()`, for `list()` and `custom()`. */
        tables: FormulaTables<TTables, TColumnId, TGroupId>;
      },
    ) => ValidationRuleBuilder<TColumnId, TGroupId, TTextContext>);

type AnyValue = string | number | Date;

/** One object behind every stage; the stage interfaces decide which methods TypeScript offers. */
class ValidationBuilderImpl<
  TColumnId extends string = string,
  TGroupId extends string = string,
  TTextContext = void,
> {
  private rule: ValidationRule<TColumnId, TGroupId, TTextContext> = { type: "custom" };

  list(values: ReadonlyArray<string | number> | FormulaTableListSource) {
    this.rule.type = "list";
    const range = formulaRangeOf(values);
    if (range) {
      if (range.kind !== "table-range") {
        throw new Error(
          "validation.list() takes a list of values or a column of another table (tables.<name>.column(id)).",
        );
      }
      this.rule.formula1 = range as FormulaTableRangeExpr;
      return this;
    }
    this.rule.source = [...(values as ReadonlyArray<string | number>)];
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

  error(message: string | ValidationMessage<TTextContext> | ValidationErrorAlert<TTextContext>) {
    this.rule.error = message;
    return this;
  }

  done() {
    return { ...this.rule };
  }
}

/**
 * A standalone rule to reuse across columns. The defaults fit any schema: a rule that reads no
 * group and no schema context can be given to a column of any table.
 */
export function validation<
  TColumnId extends string = string,
  TGroupId extends string = never,
  TTextContext = unknown,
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
      ? input(validation<TColumnId, TGroupId, TTextContext>(), {
          tables: createFormulaTables() as never,
        }).done()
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
  const { error, errorStyle } = resolveValidationError(rule.error, context);
  return {
    ...rule,
    prompt: resolveValidationMessage(rule.prompt, context),
    error,
    ...(errorStyle ? { errorStyle } : {}),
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

const ERROR_STYLES: readonly ValidationErrorStyle[] = ["stop", "warning", "information"];

function resolveValidationError<TTextContext>(
  error: ValidationRule<string, string, TTextContext>["error"],
  context: TTextContext,
): { error?: ResolvedValidationMessage; errorStyle?: ValidationErrorStyle } {
  if (
    typeof error !== "object" ||
    error === null ||
    (!("style" in error) && error.message !== undefined)
  ) {
    return { error: resolveValidationMessage(error as ValidationMessage<TTextContext>, context) };
  }

  const { title, message } = error;
  const style = "style" in error ? error.style : undefined;
  if (style !== undefined && !ERROR_STYLES.includes(style)) {
    throw new Error(
      `validation error style must be "stop", "warning" or "information", got ${JSON.stringify(style)}.`,
    );
  }
  const resolvedMessage = resolveLazyText(message, context);
  const resolvedTitle = resolveLazyText(title, context);
  return {
    ...(resolvedMessage || resolvedTitle
      ? {
          error: {
            ...(resolvedTitle ? { title: resolvedTitle } : {}),
            message: resolvedMessage ?? "",
          },
        }
      : {}),
    ...(style && style !== "stop" ? { errorStyle: style } : {}),
  };
}

/** The range behind `tables.<name>.column(id)`, read through the brand `withFormulaRange` sets. */
function formulaRangeOf(value: unknown): FormulaTableRangeExpr | { kind: string } | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  for (const key of Object.getOwnPropertySymbols(value)) {
    const target = (value as Record<symbol, unknown>)[key];
    if (typeof target === "object" && target !== null && "kind" in target) {
      return target as { kind: string };
    }
  }
  return undefined;
}
