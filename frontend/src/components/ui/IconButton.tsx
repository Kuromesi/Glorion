import { forwardRef, type ButtonHTMLAttributes } from 'react'
import Button, { type ButtonVariant, type ButtonSize } from './Button'

// A Button specialized for icon-only use. aria-label is required (not optional)
// because the visual label is absent.
interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  'aria-label': string
  variant?: ButtonVariant
  size?: ButtonSize
}

const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ variant = 'ghost', 'aria-label': ariaLabel, ...rest }, ref) => (
    <Button ref={ref} variant={variant} iconOnly aria-label={ariaLabel} {...rest} />
  ),
)

IconButton.displayName = 'IconButton'
export default IconButton
