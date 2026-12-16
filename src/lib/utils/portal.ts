/** @desc 把节点挂到 document.body，避开祖先 backdrop-filter、transform 对固定定位弹窗的包含块限制 */
export const portal = (node: HTMLElement) => {
    const target = document.body
    target.appendChild(node)
    return {
        destroy: () => {
            if (node.parentNode === target) target.removeChild(node)
        }
    }
}
