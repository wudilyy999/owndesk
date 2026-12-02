export const toastFrontendError = (message, title = "") =>
  window.showToast(`${title}: ${message}`)
export const toastFrontendSuccess = toastFrontendError
export const toastFrontendInfo = toastFrontendError
