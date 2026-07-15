import { forwardRef, type ButtonHTMLAttributes } from 'react'
import './button.css'

export type ButtonVariant = 'primary' | 'clay' | 'secondary' | 'ghost' | 'destructive'
export type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  iconOnly?: boolean
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', iconOnly = false, className, children, ...rest }, ref) => {
    const classes = [
      'button',
      `button--${variant}`,
      `button--${size}`,
      iconOnly ? 'button--iconOnly' : '',
      className ?? '',
    ]
      .filter(Boolean)
      .join(' ')

    return (
      <button ref={ref} className={classes} {...rest}>
        {children}
      </button>
    )
  },
)

Button.displayName = 'Button'
export default Button
