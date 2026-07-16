export interface ScheduledInstrumentVoice {
  readonly sources: readonly AudioScheduledSourceNode[];
  readonly nodes: readonly AudioNode[];
  readonly tailSeconds: number;
  readonly cleanup?: () => void;
}
