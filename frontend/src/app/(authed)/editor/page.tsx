import { redirect } from "next/navigation";

/**
 * /editor 直下へのアクセス時は / にリダイレクトする。
 */
export default function EditorIndexPage() {
  redirect("/");
}
