import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useBlocker, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import Modal from '../components/Modal'
import { useToast } from '../components/toast-context'
import { usersApi } from '../api/users'
import { userProfileKey } from '../hooks/use-profile'
import { useAuthStore } from '../stores/auth-store'
import {
  isProfileFormDirty,
  normalizeProfileForm,
  profileCharacterCount,
  profileToForm,
  validateAvatarFile,
  validateProfileForm,
  type ProfileFormErrors,
  type ProfileFormValues,
} from '../lib/profile-form'
import type { UserProfileView } from '../types/api'
import './tab-page.css'
import './ProfileEditPage.css'

function initialOf(name: string): string {
  return name.charAt(0).toUpperCase() || '?'
}

const EMPTY_PROFILE_FORM: ProfileFormValues = { displayName: '', bio: '', homeCity: '' }

export default function ProfileEditPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useAuthStore(state => state.user)
  const updateUser = useAuthStore(state => state.updateUser)
  const { showToast } = useToast()
  const [initial] = useState<ProfileFormValues>(() => (user ? profileToForm(user) : EMPTY_PROFILE_FORM))
  const [form, setForm] = useState<ProfileFormValues>(initial)
  const [errors, setErrors] = useState<ProfileFormErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [avatarPreview, setAvatarPreview] = useState(user?.avatar_url ?? null)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [avatarOperationCompleted, setAvatarOperationCompleted] = useState(false)
  const [navigationReady, setNavigationReady] = useState(false)
  const [saveCompleted, setSaveCompleted] = useState(false)
  const mounted = useRef(true)
  const avatarObjectUrl = useRef<string | null>(null)
  const dirty = isProfileFormDirty(form, initial)
  const busy = submitting || avatarUploading
  const blocker = useBlocker((dirty || avatarUploading) && !navigationReady)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (avatarObjectUrl.current) URL.revokeObjectURL(avatarObjectUrl.current)
    }
  }, [])

  useEffect(() => {
    if (!avatarOperationCompleted) return
    setAvatarOperationCompleted(false)
    if (!dirty && blocker.state === 'blocked') {
      setNavigationReady(true)
      blocker.proceed()
    }
  }, [avatarOperationCompleted, blocker, dirty])

  useEffect(() => {
    if (!saveCompleted) return
    setSaveCompleted(false)
    if (blocker.state === 'blocked') blocker.proceed()
    else navigate(-1)
  }, [blocker, navigate, saveCompleted])

  useEffect(() => {
    if ((!dirty && !avatarUploading) || navigationReady) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [avatarUploading, dirty, navigationReady])

  if (!user) return null

  const updateField = (field: keyof ProfileFormValues, value: string) => {
    setForm(previous => ({ ...previous, [field]: value }))
    setErrors(previous => ({ ...previous, [field]: undefined }))
    setSaveFailed(false)
  }

  const leave = () => {
    if (busy) return
    navigate(-1)
  }

  const replaceAvatarPreview = (url: string | null, objectUrl: string | null = null) => {
    if (avatarObjectUrl.current) URL.revokeObjectURL(avatarObjectUrl.current)
    avatarObjectUrl.current = objectUrl
    setAvatarPreview(url)
  }

  const handleAvatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || avatarUploading) return
    const validationError = validateAvatarFile(file)
    if (validationError) {
      setAvatarError(validationError)
      return
    }

    const preview = URL.createObjectURL(file)
    replaceAvatarPreview(preview, preview)
    setAvatarError(null)
    setAvatarUploading(true)
    try {
      const { data } = await usersApi.uploadAvatar(file)
      if (!mounted.current) return
      const updated = data.data
      replaceAvatarPreview(updated.avatar_url)
      updateUser(updated)
      queryClient.setQueryData<UserProfileView>(userProfileKey(updated.id), previous =>
        previous ? { ...previous, avatar_url: updated.avatar_url } : previous,
      )
      await queryClient.invalidateQueries({ queryKey: userProfileKey(updated.id) })
      if (!mounted.current) return
      showToast('头像已更新', 'success')
    } catch {
      if (!mounted.current) return
      replaceAvatarPreview(user.avatar_url)
      setAvatarError('头像上传失败，请稍后重试')
      showToast('头像上传失败，请稍后重试', 'error')
    } finally {
      if (mounted.current) {
        setAvatarUploading(false)
        setAvatarOperationCompleted(true)
      }
    }
  }

  const continueEditing = () => {
    if (blocker.state === 'blocked') blocker.reset()
  }

  const discardAndLeave = () => {
    setNavigationReady(true)
    if (blocker.state === 'blocked') blocker.proceed()
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return
    const nextErrors = validateProfileForm(form)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    const normalized = normalizeProfileForm(form)
    setSubmitting(true)
    setSaveFailed(false)
    try {
      const { data } = await usersApi.updateMe({
        display_name: normalized.displayName,
        bio: normalized.bio,
        home_city: normalized.homeCity,
      })
      const updated = data.data
      if (!mounted.current) return
      updateUser(updated)
      queryClient.setQueryData<UserProfileView>(userProfileKey(updated.id), previous =>
        previous
          ? {
              ...previous,
              display_name: updated.display_name,
              avatar_url: updated.avatar_url,
              bio: updated.bio ?? null,
              home_city: updated.home_city ?? null,
            }
          : previous,
      )
      await queryClient.invalidateQueries({ queryKey: userProfileKey(updated.id) })
      if (!mounted.current) return
      showToast('资料已更新', 'success')
      setNavigationReady(true)
      setSaveCompleted(true)
    } catch {
      if (!mounted.current) return
      setSaveFailed(true)
      showToast('保存失败，请稍后重试', 'error')
    } finally {
      if (mounted.current) setSubmitting(false)
    }
  }

  return (
    <main className="tab-page profile-edit-page">
      <div className="tab-page__shell profile-edit-page__shell">
        <nav className="profile-edit-page__topbar" aria-label="页面导航">
          <button type="button" className="profile-edit-page__back" aria-label="返回" onClick={leave} disabled={busy}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <h1>编辑资料</h1>
          <span aria-hidden="true" />
        </nav>

        <section className="profile-edit-page__identity" aria-label="当前用户">
          <div className="profile-edit-page__avatar-wrap">
            <div className="profile-edit-page__avatar">
              {avatarPreview ? <img src={avatarPreview} alt="头像预览" /> : initialOf(user.display_name)}
            </div>
            <label className="profile-edit-page__avatar-action" aria-label="选择头像图片">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M14.5 5 13 3h-2L9.5 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.5Z" />
                <circle cx="12" cy="12" r="3.2" />
              </svg>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label="上传头像"
                disabled={busy}
                onChange={handleAvatarChange}
              />
            </label>
          </div>
          <p>{avatarUploading ? '头像上传中…' : '点击相机更换头像，选择后立即保存'}</p>
          {avatarError ? <small className="profile-edit-page__avatar-error">{avatarError}</small> : null}
        </section>

        <form className="profile-edit-form" onSubmit={handleSubmit} noValidate>
          <label className="profile-edit-field">
            <span>昵称</span>
            <input
              value={form.displayName}
              onChange={event => updateField('displayName', event.target.value)}
              maxLength={50}
              autoComplete="nickname"
              aria-invalid={errors.displayName ? 'true' : undefined}
              aria-describedby={errors.displayName ? 'profile-name-error' : undefined}
            />
            {errors.displayName ? (
              <small id="profile-name-error" className="profile-edit-field__error">
                {errors.displayName}
              </small>
            ) : null}
          </label>

          <label className="profile-edit-field">
            <span>个人简介</span>
            <textarea
              aria-label="个人简介"
              value={form.bio}
              onChange={event => updateField('bio', event.target.value)}
              maxLength={100}
              rows={4}
              placeholder="写点什么让搭子了解你…"
              aria-invalid={errors.bio ? 'true' : undefined}
              aria-describedby={errors.bio ? 'profile-bio-error' : 'profile-bio-count'}
            />
            <span id="profile-bio-count" className="profile-edit-field__count">
              {profileCharacterCount(form.bio)} / 100
            </span>
            {errors.bio ? (
              <small id="profile-bio-error" className="profile-edit-field__error">
                {errors.bio}
              </small>
            ) : null}
          </label>

          <label className="profile-edit-field">
            <span>常驻城市</span>
            <input
              value={form.homeCity}
              onChange={event => updateField('homeCity', event.target.value)}
              maxLength={50}
              autoComplete="address-level2"
              placeholder="例如：杭州"
              aria-invalid={errors.homeCity ? 'true' : undefined}
              aria-describedby={errors.homeCity ? 'profile-city-error' : undefined}
            />
            {errors.homeCity ? (
              <small id="profile-city-error" className="profile-edit-field__error">
                {errors.homeCity}
              </small>
            ) : null}
          </label>

          {saveFailed ? (
            <p className="profile-edit-form__error" role="alert">
              保存失败，请稍后重试。
            </p>
          ) : null}

          <div className="profile-edit-form__actions">
            <button type="submit" className="profile-edit-form__save" disabled={!dirty || busy}>
              {submitting ? '保存中…' : '保存修改'}
            </button>
            <button type="button" className="profile-edit-form__cancel" onClick={leave} disabled={busy}>
              取消
            </button>
          </div>
          <p className="profile-edit-form__privacy">以上信息将展示在你的公开主页中</p>
        </form>
      </div>

      {blocker.state === 'blocked' && busy ? (
        <Modal title={avatarUploading ? '正在上传头像' : '正在保存'} cancelText="继续等待" onCancel={continueEditing}>
          <p className="profile-edit-discard-copy">
            {avatarUploading ? '头像正在上传，请稍候。' : '资料正在保存，完成后将自动返回。'}
          </p>
        </Modal>
      ) : blocker.state === 'blocked' ? (
        <Modal
          title="放弃修改"
          confirmText="放弃修改"
          cancelText="继续编辑"
          destructive
          onCancel={continueEditing}
          onConfirm={discardAndLeave}
        >
          <p className="profile-edit-discard-copy">当前修改尚未保存，确定要离开吗？</p>
        </Modal>
      ) : null}
    </main>
  )
}
