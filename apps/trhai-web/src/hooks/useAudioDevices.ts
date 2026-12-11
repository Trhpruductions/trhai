"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { describeDevices, type DeviceChoice } from "../lib/audioDevices";

// The microphones and speakers on this PC, kept up to date as they are plugged in and out.
//
// Names appear only once the browser has let this page use a microphone at least once; before that every device
// has an empty label, and describeDevices gives them stand-in names ("Microphone 1") so the list still works.

export type AudioDevices = {
  inputs: DeviceChoice[];
  outputs: DeviceChoice[];
  /** Whether the browser lets the page choose where sound plays (setSinkId). Not every browser does. */
  canPickSpeaker: boolean;
  refresh: () => void;
};

const noDevices: DeviceChoice[] = [{ id: "", label: "System default" }];

export function useAudioDevices(): AudioDevices {
  const [inputs, setInputs] = useState<DeviceChoice[]>(noDevices);
  const [outputs, setOutputs] = useState<DeviceChoice[]>(noDevices);
  const [canPickSpeaker, setCanPickSpeaker] = useState(false);

  const refresh = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices.enumerateDevices()
      .then((list) => {
        const raw = list.map((device) => ({ deviceId: device.deviceId, kind: device.kind, label: device.label }));
        setInputs(describeDevices(raw, "audioinput"));
        setOutputs(describeDevices(raw, "audiooutput"));
      })
      .catch(() => { /* the list stays as it was; the default always works */ });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's features do not exist on the server
    setCanPickSpeaker(typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype);
    refresh();
    const media = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
    media?.addEventListener?.("devicechange", refresh);
    return () => media?.removeEventListener?.("devicechange", refresh);
  }, [refresh]);

  // One object that changes only when the lists do: it sits in a context that must not be rebuilt every frame.
  return useMemo(() => ({ inputs, outputs, canPickSpeaker, refresh }), [inputs, outputs, canPickSpeaker, refresh]);
}
