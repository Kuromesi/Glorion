import { forwardRef, type InputHTMLAttributes } from 'react'
import './input.css'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  helperText?: string
}

const Input = forwardRef<HTMLInputElement, InputProps>(({ label, error, helperText, className, id, ...rest }, ref) => {
  const inputId = id ?? (label ? `input-${label.replace(/\s+/g, '-').toLowerCase()}` : undefined)
  const fieldClasses = ['input-field', error ? 'input-field--error' : '', className ?? ''].filter(Boolean).join(' ')

  return (
    <div className="input-wrapper">
      {label && (
        <label htmlFor={inputId} className="input-label">
          {label}
        </label>
      )}
      <input ref={ref} id={inputId} className={fieldClasses} aria-invalid={error ? 'true' : undefined} {...rest} />
      {error && <span className="input-error">{error}</span>}
      {helperText && !error && <span className="input-helper">{helperText}</span>}
    </div>
  )
})

Input.displayName = 'Input'
export default Input
