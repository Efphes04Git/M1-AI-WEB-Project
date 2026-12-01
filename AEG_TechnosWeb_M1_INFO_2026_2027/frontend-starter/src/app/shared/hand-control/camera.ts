/**
 * Module d'initialisation, de gestion et de nettoyage du flux webcam.
 */
import type { CameraOptions } from './types.js';

const DEFAULT_CAMERA_OPTIONS: Required<CameraOptions> = {
  idealWidth: 1280,
  idealHeight: 720,
  facingMode: 'user',
};

function stopStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream || typeof stream.getTracks !== 'function') return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

/**
 * Arrête proprement le flux webcam attaché à un élément <video> et libère le périphérique.
 */
export function stopCamera(videoElement: HTMLVideoElement): void {
  const srcObject = videoElement.srcObject;
  if (srcObject && typeof (srcObject as MediaStream).getTracks === 'function') {
    stopStreamTracks(srcObject as MediaStream);
  }
  if (typeof videoElement.pause === 'function') {
    videoElement.pause();
  }
  videoElement.srcObject = null;
}

/**
 * Initialise le flux webcam sur l'élément <video> fourni et attend que les dimensions soient prêtes.
 */
export async function setupCamera(
  videoElement: HTMLVideoElement,
  options: CameraOptions = {}
): Promise<HTMLVideoElement> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const errorMsg = "L'API MediaDevices / getUserMedia n'est pas supportée par ce navigateur.";
    console.error(`[Camera] Erreur: ${errorMsg}`);
    throw new Error(errorMsg);
  }

  const config = { ...DEFAULT_CAMERA_OPTIONS, ...options };

  const constraints: MediaStreamConstraints = {
    video: {
      width: { ideal: config.idealWidth },
      height: { ideal: config.idealHeight },
      facingMode: config.facingMode,
    },
    audio: false,
  };

  let acquiredStream: MediaStream | null = null;

  try {
    acquiredStream = await navigator.mediaDevices.getUserMedia(constraints);
    videoElement.srcObject = acquiredStream;

    return await new Promise<HTMLVideoElement>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        videoElement.removeEventListener('loadeddata', handleLoadedData);
        videoElement.removeEventListener('error', handleError);
      };

      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        stopStreamTracks(acquiredStream);
        videoElement.srcObject = null;
        reject(err);
      };

      const handleLoadedData = async () => {
        if (settled) return;
        cleanup();
        try {
          await videoElement.play();
          videoElement.width = videoElement.videoWidth;
          videoElement.height = videoElement.videoHeight;
          settled = true;
          resolve(videoElement);
        } catch (playError) {
          const playErrMsg = `Erreur lors de la lecture du flux vidéo: ${
            playError instanceof Error ? playError.message : String(playError)
          }`;
          console.error(`[Camera] ${playErrMsg}`);
          fail(new Error(playErrMsg));
        }
      };

      const handleError = () => {
        const err = new Error("Erreur de chargement de l'élément vidéo.");
        console.error(`[Camera] ${err.message}`);
        fail(err);
      };

      if (videoElement.readyState >= 2 && videoElement.videoWidth > 0) {
        void handleLoadedData();
      } else {
        videoElement.addEventListener('loadeddata', handleLoadedData, { once: true });
        videoElement.addEventListener('error', handleError, { once: true });
      }
    });
  } catch (error) {
    stopStreamTracks(acquiredStream);
    if (videoElement.srcObject === acquiredStream) {
      videoElement.srcObject = null;
    }

    let message = 'Accès à la caméra refusé ou indisponible.';
    if (error instanceof DOMException) {
      if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
        message = 'Permission refusée : Veuillez autoriser l’accès à votre caméra.';
      } else if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
        message = 'Aucune caméra détectée sur votre appareil.';
      } else if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
        message = 'La caméra est déjà utilisée par une autre application.';
      } else {
        message = `Erreur caméra (${error.name}) : ${error.message}`;
      }
    } else if (error instanceof Error) {
      message = error.message;
    }

    console.error(`[Camera] ${message}`, error);
    throw new Error(message);
  }
}
