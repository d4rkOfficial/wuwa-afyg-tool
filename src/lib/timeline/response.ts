/**
 * @desc 偏谐响应（震谐 / 骇破 / 恒谐）在技能表里的命中名匹配。
 *
 * 技能表的行名形如 `震谐响应·粒子射流伤害`、`恒谐响应·裁妄作蕊伤害`，而配置里存的是完整响应名。
 * 取响应名去掉「响应」后的前缀做包含匹配，兼容「XX响应·…」与「XX·…」两种行名；同一套判定用于
 * 技能表预热、条目建设与伤害列表展示，避免各处各写一份关键字。
 */
export const responseKeywordOf = (responseName: string): string => responseName.replace('响应', '')

/** @desc 技能表命中是否属于该响应 */
export const isResponseHit = (hitName: string, responseName: string): boolean =>
    hitName.includes(responseKeywordOf(responseName))

/**
 * @desc 响应名 → 结算公式。
 *
 * 恒谐响应（4.0）是真实伤害、**无视防御**，因此单独走 `constantTune`（与 `tuneBreak` 同一套基值，
 * 但乘子链里没有防御区）；震谐 / 骇破仍与处决共用 `tuneBreak`。
 */
export const responseFormulaOf = (responseName: string): 'tuneBreak' | 'constantTune' =>
    responseKeywordOf(responseName) === '恒谐' ? 'constantTune' : 'tuneBreak'
