// Types shared by the pages that show captures. They mirror `library.rs`.

export type CaptureSource =
  | { kind: 'monitor'; name: string }
  | { kind: 'allMonitors'; monitors: number }
  | { kind: 'window'; title: string }
  | { kind: 'region'; monitor: string; /** Only when it covers several monitors. */ otherMonitors?: string[]; x: number; y: number }
  | { kind: 'scrolling'; monitor: string; x: number; y: number };

export interface CaptureMetadata {
  id: string;
  capturedAt: string;
  width: number;
  height: number;
  source: CaptureSource;
}

/** Windows reports monitors as `\\.\DISPLAY1`; people know them as "Display 1". */
function monitorLabel(name: string): string {
  const number = /DISPLAY(\d+)$/i.exec(name)?.[1];
  return number ? `Display ${number}` : name;
}

export function describeSource(source: CaptureSource): string {
  switch (source.kind) {
    case 'monitor':
      return `Full screen, ${monitorLabel(source.name)}`;
    case 'allMonitors':
      return `All ${source.monitors} monitors`;
    case 'window':
      return `Window "${source.title}"`;
    case 'region':
      return `Region on ${[source.monitor, ...(source.otherMonitors ?? [])].map(monitorLabel).join(' and ')} at ${source.x}, ${source.y}`;
    case 'scrolling':
      return `Scrolling capture on ${monitorLabel(source.monitor)} at ${source.x}, ${source.y}`;
  }
}
