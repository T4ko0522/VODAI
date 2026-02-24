/**
 * sucrase の型宣言（パッケージの型が解決されない環境用）
 */
declare module "sucrase" {
  export type TransformResult = {
    code: string
    sourceMap?: unknown
  };

  export type Transform
    = "jsx"
      | "typescript"
      | "flow"
      | "imports"
      | "react-hot-loader"
      | "jest";

  export type TransformOptions = {
    transforms: Array<Transform>
    jsxRuntime?: "classic" | "automatic" | "preserve"
    filePath?: string
  };

  export function transform(
    code: string,
    options: TransformOptions,
  ): TransformResult;
}
