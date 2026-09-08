// Document upload helper.
// NATIVE: expo-file-system uploadAsync MULTIPART — the runtime builds the
// multipart body + boundary correctly (avoids RN's "Unsupported FormDataPart").
// WEB: fetch + real Blob (react-native-web can't use the { uri } file shape).
import * as FileSystem from "expo-file-system/legacy";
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
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

  if (Platform.OS === "web") {
    const form = new FormData();
    const blob = await (await fetch(uri)).blob();
    form.append("file", blob, name);
    if (projectId) form.append("project_id", projectId);
    const res = await fetch(`${BASE}/documents/upload`, { method: "POST", headers, body: form });
    const text = await res.text();
    const data = safeJson(text);
    if (!res.ok) throw new Error(errMsg(data));
    return data;
  }

  const result = await FileSystem.uploadAsync(`${BASE}/documents/upload`, uri, {
    httpMethod: "POST",
    uploadType: FileSystem.FileSystemUploadType.MULTIPART,
    fieldName: "file",
    mimeType: type,
    parameters: projectId ? { project_id: projectId } : undefined,
    headers,
  });
  const data = safeJson(result.body);
  if (result.status < 200 || result.status >= 300) throw new Error(errMsg(data, result.status));
  return data;
}

function safeJson(text: string | null | undefined): any {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function errMsg(data: any, status?: number): string {
  const detail = (data && (data.detail || data.message)) || (status ? `Upload failed (${status})` : "Upload failed");
  return typeof detail === "string" ? detail : "Upload failed";
}

// Auth'd URL for displaying/opening a stored file (token in query so web
// <img>/expo-image can read it without custom headers).
export function fileUri(storagePath: string, token: string | null): string {
  if (!storagePath) return "";
  const q = token ? `?token=${encodeURIComponent(token)}` : "";
  return `${BASE}/files/${storagePath}${q}`;
}
