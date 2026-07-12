export interface FriendCodeScannerControls {
  stop: () => void
}

async function createQrReader() {
  const { BrowserQRCodeReader } = await import('@zxing/browser')
  return new BrowserQRCodeReader(undefined, { delayBetweenScanAttempts: 200 })
}

export async function decodeFriendCodeImage(file: File) {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file)
    try {
      if (bitmap.width > 8192 || bitmap.height > 8192 || bitmap.width * bitmap.height > 25_000_000) {
        throw Object.assign(new Error('Image dimensions are too large'), { name: 'ImageTooLargeError' })
      }
    } finally {
      bitmap.close()
    }
  }
  const imageUrl = URL.createObjectURL(file)
  try {
    const reader = await createQrReader()
    const result = await reader.decodeFromImageUrl(imageUrl)
    return result.getText()
  } finally {
    URL.revokeObjectURL(imageUrl)
  }
}

function stopVideoStream(video: HTMLVideoElement, stream: MediaStream) {
  stream.getTracks().forEach(track => track.stop())
  if (video.srcObject === stream) video.srcObject = null
}

export async function startFriendCodeScanner(
  video: HTMLVideoElement,
  onResult: (value: string) => void,
): Promise<FriendCodeScannerControls> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw Object.assign(new Error('Camera access is unavailable'), { name: 'NotSupportedError' })
  }

  const reader = await createQrReader()
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' } },
  })
  try {
    const controls = await reader.decodeFromStream(stream, video, result => {
      if (result) onResult(result.getText())
    })

    let stopped = false
    return {
      stop: () => {
        if (stopped) return
        stopped = true
        controls.stop()
        stopVideoStream(video, stream)
      },
    }
  } catch (error) {
    stopVideoStream(video, stream)
    throw error
  }
}
