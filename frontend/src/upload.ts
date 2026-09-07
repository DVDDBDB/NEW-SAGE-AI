// Multipart upload helper for Object-Storage-backed documents.
// Handles the web/native FormData split and returns the parsed JSON body.
import { Platform } from "react-native";

import { getToken } from "@/src/api";

const BASE = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api`;

export async function uploadDocument(
  uri: string,
  name: string,
  type: string,
  projectId?: string | null,
): Promise<any> {
  const token = await getToken();
  const form = new FormData();
  if (Platform.OS === "web") {
    const blob = await (await fetch(uri)).blob();
    form.append("file", blob, name);
  } else {
    form.append("file", { uri, name, type } as any);
  }
  if (projectId) form.append("project_id", projectId);

  const res = await fetch(`${BASE}/documents/upload`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const detail = (data && (data.detail || data.message)) || "Upload failed";
    throw new Error(typeof detail === "string" ? detail : "Upload failed");
  }
  return data;
}

// Build an auth'd URL for displaying/opening a stored file (token in query so
// web <img>/expo-image can read it without custom headers).
export function fileUri(storagePath: string, token: string | null): string {
  if (!storagePath) return "";
  const q = token ? `?token=${encodeURIComponent(token)}` : "";
  return `${BASE}/files/${storagePath}${q}`;
}
