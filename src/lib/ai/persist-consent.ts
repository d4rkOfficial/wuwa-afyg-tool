/** @desc 持久化笔记 / 沙箱的用户同意状态（会话级，不持久化） */
export type PersistKind = 'note' | 'sandbox'

const granted = new Set<PersistKind>()

export const hasPersistConsent = (kind: PersistKind): boolean => granted.has(kind)

export const grantPersistConsent = (kind: PersistKind): void => {
    granted.add(kind)
}

export const resetPersistConsent = (): void => {
    granted.clear()
}
