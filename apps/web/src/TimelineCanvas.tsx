import { useEffect, useRef } from "react";
import {
  drawArrangement,
  type ArrangementView,
} from "@wdaw/timeline-renderer";

const arrangement: ArrangementView = {
  durationBeats: 32,
  playheadBeat: 6.4,
  tracks: [
    {
      id: "track-drums",
      color: "#f38ba8",
      clips: [
        { id: "clip-a", startBeat: 0, durationBeats: 8, label: "Drum loop" },
        { id: "clip-b", startBeat: 8, durationBeats: 8, label: "Drum loop" },
      ],
    },
    {
      id: "track-bass",
      color: "#8bd5ca",
      clips: [{ id: "clip-c", startBeat: 4, durationBeats: 12, label: "Bass idea" }],
    },
    {
      id: "track-keys",
      color: "#c6a0f6",
      clips: [{ id: "clip-d", startBeat: 12, durationBeats: 12, label: "Keys" }],
    },
  ],
};

export function TimelineCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const bounds = canvas.getBoundingClientRect();
      const pixelRatio = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(bounds.width * pixelRatio));
      canvas.height = Math.max(1, Math.floor(bounds.height * pixelRatio));

      const context = canvas.getContext("2d");
      if (!context) return;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      drawArrangement(context, bounds.width, bounds.height, arrangement);
    };

    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, []);

  return <canvas ref={canvasRef} className="timeline-canvas" aria-label="Arrangement timeline preview" />;
}
