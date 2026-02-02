export type IsEqual<A, B> = A extends B
  ? B extends A
    ? [true, A]
    : [false, A]
  : [false, A];

export type Never<T> = T extends [true, infer U] ? U : never;

export type EqualOrNever<A, B> = Never<IsEqual<A, B>>;

export type Metadata = {
  id: string
  username: string
  email: string
};

export type OmitMultiple<T, K extends keyof T | readonly (keyof T)[]> = Omit<
  T,
  K extends readonly (keyof T)[] ? K[number] : K
>;

export type ReplaceFirstArg<FUNCTION, ARG> = FUNCTION extends (
  _a: unknown,
  ...args: infer AFTER
) => infer RET
  ? (a: ARG, ...args: AFTER) => RET
  : never;
