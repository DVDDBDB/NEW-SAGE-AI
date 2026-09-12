// Live, on-device speech-to-text for the visible transcript while recording.
// Native/dev-build only (expo-speech-recognition). On web / Expo Go this is a
// no-op and callers fall back to the backend transcription of recorded audio.
import Constants from "expo-constants";
import { useCallback, useRef, useState } from "react";
import { Platform } from "react-native";

import { ExpoSpeechRecognitionModule } from "expo-speech-recognition";

export function speechSupported(): boolean {
  if (Platform.OS === "web") return false;
  if (Constants.appOwnership === "expo") return false; // native module absent in Expo Go
  return true;
}

export function useLiveTranscription(lang?: string) {
  const supported = speechSupported();
  const [transcript, setTranscript] = useState("");
  const [listening, setListening] = useState(false);
  const finalRef = useRef("");
  const subs = useRef<{ remove: () => void }[]>([]);

  const clearSubs = () => {
    subs.current.forEach((s) => {
      try {
        s.remove();
      } catch {
        /* noop */
      }
    });
    subs.current = [];
  };

  const start = useCallback(async (): Promise<boolean> => {
    if (!supported) return false;
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) return false;
      finalRef.current = "";
      setTranscript("");
      clearSubs();
      subs.current.push(
        ExpoSpeechRecognitionModule.addListener("result", (e: any) => {
          const t = e?.results?.[0]?.transcript ?? "";
          if (t) setTranscript(t);
          if (e?.isFinal && t) finalRef.current = t;
        }),
      );
      subs.current.push(ExpoSpeechRecognitionModule.addListener("end", () => setListening(false)));
      subs.current.push(ExpoSpeechRecognitionModule.addListener("error", () => setListening(false)));
      ExpoSpeechRecognitionModule.start({
        lang: lang && lang !== "auto" ? lang : "en-US",
        interimResults: true,
        continuous: true,
      });
      setListening(true);
      return true;
    } catch {
      clearSubs();
      setListening(false);
      return false;
    }
  }, [supported, lang]);

  const stop = useCallback(async (): Promise<string> => {
    try {
      await ExpoSpeechRecognitionModule.stop();
    } catch {
      /* noop */
    }
    clearSubs();
    setListening(false);
    return (finalRef.current || transcript || "").trim();
  }, [transcript]);

  return { supported, transcript, listening, start, stop };
}
