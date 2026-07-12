import { useEffect, useRef, useState } from 'react'
import Button from '../ui/Button'
import { parseFriendCode } from '../../utils/friend-code'
import { decodeFriendCodeImage, startFriendCodeScanner, type FriendCodeScannerControls } from './friend-code-scanner'

interface FriendCodeScannerProps {
  onScan: (code: string) => void
  expectedOrigin?: string
}

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])
const MAX_IMAGE_SIZE = 5 * 1024 * 1024

function cameraErrorMessage(error: unknown) {
  const name = (error as { name?: string }).name
  if (name === 'NotAllowedError' || name === 'SecurityError') return '没有相机权限，请在浏览器设置中允许访问相机。'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return '没有找到可用的相机。'
  if (name === 'NotReadableError' || name === 'AbortError') return '相机正被其他应用占用，请关闭后重试。'
  if (name === 'NotSupportedError') return '当前浏览器或页面环境不支持相机扫码，请使用搭子链接。'
  return '相机启动失败，请重试或使用搭子链接。'
}

export default function FriendCodeScanner({ onScan, expectedOrigin }: FriendCodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const controlsRef = useRef<FriendCodeScannerControls | null>(null)
  const scanHandledRef = useRef(false)
  const mountedRef = useRef(true)
  const startingRef = useRef(false)
  const attemptRef = useRef(0)
  const imageAttemptRef = useRef(0)
  const expectedOriginRef = useRef(expectedOrigin)
  expectedOriginRef.current = expectedOrigin
  const [status, setStatus] = useState<'idle' | 'starting' | 'scanning' | 'error'>('idle')
  const [decodingImage, setDecodingImage] = useState(false)
  const [message, setMessage] = useState('')

  const stop = () => {
    attemptRef.current += 1
    startingRef.current = false
    controlsRef.current?.stop()
    controlsRef.current = null
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      imageAttemptRef.current += 1
      stop()
    }
  }, [])

  const start = async () => {
    const video = videoRef.current
    if (!video || startingRef.current) return
    imageAttemptRef.current += 1
    setDecodingImage(false)
    stop()
    startingRef.current = true
    const attempt = attemptRef.current
    scanHandledRef.current = false
    setMessage('')
    setStatus('starting')
    try {
      const controls = await startFriendCodeScanner(video, rawValue => {
        if (!mountedRef.current || attempt !== attemptRef.current || scanHandledRef.current) return
        const code = parseFriendCode(rawValue, expectedOriginRef.current)
        if (!code) {
          if (mountedRef.current) setMessage('没有识别到有效的搭子码，请对准搭子二维码')
          return
        }
        scanHandledRef.current = true
        stop()
        onScan(code)
      })
      if (!mountedRef.current || scanHandledRef.current || attempt !== attemptRef.current) {
        controls.stop()
        return
      }
      controlsRef.current = controls
      setStatus('scanning')
    } catch (error) {
      if (attempt !== attemptRef.current) return
      stop()
      if (!mountedRef.current) return
      setMessage(cameraErrorMessage(error))
      setStatus('error')
    } finally {
      if (attempt === attemptRef.current) startingRef.current = false
    }
  }

  const selectImage = async (file: File | undefined) => {
    if (!file) return
    stop()
    if (!ALLOWED_IMAGE_TYPES.has(file.type) || file.size === 0) {
      setMessage('请选择 PNG、JPEG 或 WebP 格式的二维码图片。')
      setStatus('error')
      return
    }
    if (file.size > MAX_IMAGE_SIZE) {
      setMessage('二维码图片不能超过 5 MB。')
      setStatus('error')
      return
    }

    const attempt = ++imageAttemptRef.current
    setStatus('idle')
    setMessage('')
    setDecodingImage(true)
    try {
      const rawValue = await decodeFriendCodeImage(file)
      if (!mountedRef.current || attempt !== imageAttemptRef.current) return
      const code = parseFriendCode(rawValue, expectedOriginRef.current)
      if (!code) {
        setMessage('没有识别到有效的搭子码，请选择清晰完整的二维码图片。')
        setStatus('error')
        return
      }
      onScan(code)
    } catch {
      if (!mountedRef.current || attempt !== imageAttemptRef.current) return
      setMessage('没有识别到二维码，请选择清晰完整的图片。')
      setStatus('error')
    } finally {
      if (mountedRef.current && attempt === imageAttemptRef.current) setDecodingImage(false)
    }
  }

  return (
    <div className="friends-scanner">
      <div className="friends-scanbox">
        <video ref={videoRef} muted playsInline aria-label="搭子码相机预览" />
        <i className="tl" />
        <i className="tr" />
        <i className="bl" />
        <i className="br" />
        {status === 'scanning' ? <span /> : null}
      </div>
      <div className="friends-scan-actions">
        {status === 'idle' && !decodingImage ? (
          <Button size="sm" onClick={() => void start()} aria-label="打开相机扫码">
            打开相机
          </Button>
        ) : null}
        {status === 'scanning' ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              stop()
              setMessage('')
              setStatus('idle')
            }}
            aria-label="停止扫码"
          >
            关闭相机
          </Button>
        ) : null}
        {status === 'error' ? (
          <Button size="sm" onClick={() => void start()} aria-label="重新打开相机">
            重试
          </Button>
        ) : null}
        <label className="friends-upload-qr">
          <span>{decodingImage ? '正在识别图片…' : '从相册选择'}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="从相册选择搭子二维码"
            disabled={decodingImage}
            onChange={event => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              void selectImage(file)
            }}
          />
        </label>
      </div>
      {status === 'starting' ? (
        <p className="friends-hint" role="status">
          正在打开相机…
        </p>
      ) : null}
      {status === 'scanning' ? (
        <p className="friends-hint" role="status">
          将搭子二维码放入框内
        </p>
      ) : null}
      {status === 'error' ? (
        <p className="friends-hint" role="alert">
          {message}
        </p>
      ) : null}
      {status === 'scanning' && message ? (
        <p className="friends-hint" role="status">
          {message}
        </p>
      ) : null}
    </div>
  )
}
