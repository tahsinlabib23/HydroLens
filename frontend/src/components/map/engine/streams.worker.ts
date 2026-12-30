import { traceStreams, type StreamsQuestion } from './streams.ts';

self.onmessage = (event: MessageEvent<{ id: number; question: StreamsQuestion }>) => {
  const streams = traceStreams(event.data.question);
  (self as unknown as Worker).postMessage({ id: event.data.id, streams }, [streams.points.buffer, streams.starts.buffer, streams.pace.buffer, streams.lines.points.buffer, streams.lines.starts.buffer, streams.lines.of.buffer]);
};
