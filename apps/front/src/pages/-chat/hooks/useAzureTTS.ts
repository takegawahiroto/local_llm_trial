import { atom, useAtom } from "jotai";
import type { SpeakerAudioDestination } from "microsoft-cognitiveservices-speech-sdk";
import { useCallback, useState } from "react";
import { apiClient } from "@/api-client";

const playerAtom = atom<SpeakerAudioDestination | undefined>(undefined);

const useAzureTTS = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [currentPlayer, setCurrentPlayer] = useAtom(playerAtom);

  const synthesizeSpeech = useCallback(
    async (text: string, voiceName = "ja-JP-NanamiNeural") => {
      /** 音声リスト
       * ja-JP-NanamiNeural (女性)
       * ja-JP-KeitaNeural (男性)
       * ja-JP-AoiNeural (女性)
       * ja-JP-DaichiNeural (男性)
       * ja-JP-MayuNeural (女性)
       * ja-JP-NaokiNeural (男性)
       * ja-JP-ShioriNeural (女性)
       * ja-JP-MasaruMultilingualNeural 1、3 (男性)
       */

      if (currentPlayer) {
        currentPlayer.mute();
        currentPlayer.close();
      }
      const sdk = await import("microsoft-cognitiveservices-speech-sdk");

      const token = await apiClient.api["speach-token"].$get({});
      if (!token.ok) {
        setError(`Failed to get speech token: ${token}`);
        return;
      }
      const data = await token.json();
      const speechConfig = sdk.SpeechConfig.fromAuthorizationToken(
        data.token,
        data.region,
      );
      speechConfig.speechSynthesisVoiceName = voiceName;
      speechConfig.speechSynthesisLanguage = "ja-JP";
      const player = new sdk.SpeakerAudioDestination();
      setCurrentPlayer(player);

      const audioConfig = sdk.AudioConfig.fromSpeakerOutput(player);
      const synthesizer = new sdk.SpeechSynthesizer(speechConfig, audioConfig);

      setIsLoading(true);
      setError(undefined);

      try {
        const ssml = createSSML(text, voiceName);
        synthesizer.speakSsmlAsync(
          ssml,
          (result) => {
            if (result.reason === sdk.ResultReason.SynthesizingAudioCompleted) {
              //console.log(`Speech synthesized to speaker for text [${text}]`);
            } else {
              console.error(
                `Speech synthesis failed: ${sdk.ResultReason[result.reason]}`,
                result.errorDetails,
              );
            }
            synthesizer.close();
          },
          (error) => {
            setError(error);
            console.error(error);
            synthesizer.close();
          },
        );
      } catch (err) {
        console.error(err);
        setError((err as Error).message);
      } finally {
        setIsLoading(false);
      }
    },
    [setCurrentPlayer, currentPlayer],
  );

  const stopSpeech = useCallback(() => {
    if (currentPlayer) {
      console.log("Stopping speech synthesis");
      currentPlayer.pause();
      currentPlayer.close();
    }
  }, [currentPlayer]);

  return { synthesizeSpeech, stopSpeech, isLoading, error };
};

export default useAzureTTS;

const createSSML = (text: string, voiceName: string) => `
<speak
  version="1.0"
  xmlns="http://www.w3.org/2001/10/synthesis"
  xmlns:mstts="https://www.w3.org/2001/mstts"
  xml:lang="ja-JP"
  >
    <voice name="${voiceName}">
      <prosody rate="+30.00%">
        <mstts:express-as style="chat">
          ${text}
        </mstts:express-as>
      </prosody>
    </voice>
</speak>
`;
