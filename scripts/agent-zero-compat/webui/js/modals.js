export const closeModal = () => window.closeModal()
export async function openModal(url) {
  const element = document.createElement("dialog")
  const frame = document.createElement("iframe")
  frame.src = url
  frame.style = "width:80vw;height:80vh;border:0"
  element.append(frame)
  document.body.append(element)
  element.showModal()
  return element
}
