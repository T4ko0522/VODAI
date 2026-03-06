/**
 * @monaco-editor/react の型宣言（パッケージの型が解決されない環境用）
 */
declare module "@monaco-editor/react" {
  import type { ComponentType } from "react";

  export type Monaco = {
    languages: {
      typescript: {
        typescriptDefaults: {
          setCompilerOptions: (options: Record<string, unknown>) => void
          addExtraLib: (content: string, filePath?: string) => void
        }
        JsxEmit: Record<string, number>
        ModuleKind: Record<string, number>
        ModuleResolutionKind: Record<string, number>
        ScriptTarget: Record<string, number>
      }
    }
  };

  export type EditorProps = {
    value?: string
    defaultValue?: string
    path?: string
    language?: string
    theme?: string
    options?: Record<string, unknown>
    onChange?: (value: string | undefined) => void
    beforeMount?: (monaco: Monaco) => void
    onMount?: (editor: unknown, monaco: Monaco) => void
    loading?: React.ReactNode
  };

  export type DiffEditorProps = {
    original?: string
    modified?: string
    language?: string
    originalLanguage?: string
    modifiedLanguage?: string
    theme?: string
    options?: Record<string, unknown>
    height?: number | string
    width?: number | string
    className?: string
    loading?: React.ReactNode
    beforeMount?: (monaco: Monaco) => void
    onMount?: (editor: unknown, monaco: Monaco) => void
  };

  const Editor: ComponentType<EditorProps>;
  export default Editor;
  export const DiffEditor: ComponentType<DiffEditorProps>;
}
