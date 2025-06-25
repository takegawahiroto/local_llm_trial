import * as speechSdk from "microsoft-cognitiveservices-speech-sdk";
import { useCallback, useState } from "react";
import { apiClient } from "@/api-client";

export const useSpeechToText = ({
  language = "ja-JP",
  backend = "web",
}: {
  language: "ja-JP" | "en-US";
  backend: "web" | "web-cont" | "azure";
}) => {
  // オプトアウトされないので利用しない
  // const webStt = useWebSpeechToText({ language, continuous: false });
  // const webSttCont = useWebSpeechToText({ language, continuous: true });
  const azureStt = useAzureSpeechToText({ language });

  switch (backend) {
    // local storageに残る事があるので、web/web-contもazureに落とす
    case "web":
    case "web-cont":
    case "azure":
      return azureStt;

    default:
      throw new Error("Not implemented yet");
  }
};

const useAzureSpeechToText = ({ language, dict = [] }: { language: string; dict?: string[] }) => {
  const [sttState, setSttState] = useState<{
    state: "initializing" | "recording" | "stopped";
    finalText: string;
    intermediateText: string;
  }>({ finalText: "", intermediateText: "", state: "stopped" });
  const [recognizer, setRecognizer] = useState<speechSdk.SpeechRecognizer | null>(null);

  const createRecognizer = useCallback(async () => {
    console.log("createRecognizer");
    setSttState({
      state: "initializing",
      finalText: "",
      intermediateText: "",
    });

    const tokenRes = await apiClient.GET("/api/speach-token");
    if (tokenRes.error || !tokenRes.data) {
      throw new Error(`Failed to get speech token: ${tokenRes}`);
    }
    //const speechConfig = speechSdk.SpeechConfig.fromEndpoint(new URL(`${API_BASE_URL ?? window.location.origin}/api/stt-ws-proxy`), "dummy");
    const speechConfig = speechSdk.SpeechConfig.fromAuthorizationToken(
      tokenRes.data.token,
      tokenRes.data.region,
    );
    speechConfig.speechRecognitionLanguage = language;

    const audioConfig = speechSdk.AudioConfig.fromDefaultMicrophoneInput();
    const recognizer = new speechSdk.SpeechRecognizer(speechConfig, audioConfig);

    if (dict.length > 0) {
      const phraseList = speechSdk.PhraseListGrammar.fromRecognizer(recognizer);
      for (const phrase of dict) {
        phraseList.addPhrase(phrase);
      }
      // console.log(`addPhrases(${dict.length})`, dict);
    }
    recognizer.recognized = (_sender, event) => {
      const resultText = (event.result.text ?? "").replace(/。$/, " ");
      setSttState((prev) => {
        if (prev.state !== "recording") {
          return prev;
        }
        return {
          state: "recording",
          finalText: prev.finalText + resultText,
          intermediateText: "",
        };
      });
    };

    recognizer.recognizing = (_sender, event) => {
      setSttState((prev) => {
        if (prev.state !== "recording") {
          return prev;
        }
        return {
          state: "recording",
          finalText: prev.finalText,
          intermediateText: event.result.text ?? "",
        };
      });
    };
    recognizer.sessionStarted = (_sender, _event) => {
      // console.log("sessionStarted");
    };
    recognizer.sessionStopped = (_sender, _event) => {
      // console.log("sessionStopped");
    };
    return recognizer;
  }, [language, dict]);

  const startRecognition = useCallback(async () => {
    console.log("startRecognition");
    if (recognizer) {
      await stopRecognition();
    }

    const newRecognizer = await createRecognizer();
    setRecognizer(newRecognizer);

    try {
      await new Promise<void>((resolve, reject) => {
        newRecognizer.startContinuousRecognitionAsync(
          () => {
            setSttState({ finalText: "", intermediateText: "", state: "recording" });
            resolve();
          },
          (error) => {
            console.error(error);
            setSttState({ finalText: "", intermediateText: "", state: "stopped" });
            reject(error);
          },
        );
      });
    } catch (e: unknown) {
      if ((e as Error)?.message?.includes("recognition has already started")) {
        return;
      }
      throw e;
    }
  }, [createRecognizer, recognizer, stopRecognition]);

  const stopRecognition = useCallback(async () => {
    console.log("stopRecognition");
    await new Promise<void>((resolve, reject) => {
      setSttState({ finalText: "", intermediateText: "", state: "stopped" });
      setRecognizer(null);
      if (recognizer) {
        recognizer.stopContinuousRecognitionAsync(() => {
          recognizer.close();
          resolve();
        }, reject);
      } else {
        resolve();
      }
    });
  }, [recognizer]);

  const clear = useCallback(() => {
    console.log("clear");
    setSttState((prev) => ({
      finalText: "",
      intermediateText: "",
      state: prev.state,
    }));
  }, []);

  return {
    recognizedText: sttState.finalText + sttState.intermediateText,
    state: sttState.state,
    startRecognition,
    stopRecognition,
    clear,
  };
};
