/** @desc 目标模式的自动继续判定与续写提示 */
export const canAutoContinue = (opts: {
    active: boolean
    aborted: boolean
    nextRound: number
    maxRounds: number
}): boolean => opts.active && !opts.aborted && opts.nextRound < opts.maxRounds

export const buildGoalContinuation = (count: number, goal: string): string => {
    const lines = [
        `【自动继续第 ${count} 次】${goal ? `当前目标：${goal}` : '继续完成当前目标'}。`,
        '请接着完成剩余步骤；只有确认整个目标已经完成时，才调用 set_goal(status="done") 结束目标。'
    ]
    return lines.join('\n')
}
