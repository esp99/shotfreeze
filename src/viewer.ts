// Viewer window for a recording.
import { invoke } from '@tauri-apps/api/core';

const id = new URLSearchParams(location.search).get('id')!;
const protocolUrl = await invoke<string>('snapshot_protocol_url');
document.querySelector<HTMLVideoElement>('#video')!.src = `${protocolUrl}video/${id}`;
