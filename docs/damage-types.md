# 伤害类型

伤害类型由工坊 info 计算并下发，工具箱只读使用。

| 条目        | 来源                                                         |
| ----------- | ------------------------------------------------------------ |
| 角色技能    | `CharacterInfo.skills[].damageTypes`（与 `values` 逐行对齐） |
| 声骸技能    | `EchoInfo.skill.damageTypes`                                 |
| 自定义直伤  | 排轴阶段用户必选，写入 `CustomHit.damageTypes`               |
| 处决 / 偏谐 | `处决`                                                       |
| 效应结算    | `效应伤害`                                                   |
| 非伤害行    | 倍率行没有 element（冷却 / 能量 / 耐力等）→ 空数组，不推导   |

排轴选择倍率时，类型写入 `SkillHit.damageTypes`；计算只读，不提供修改入口。

推导与延奏倍率补全都在工坊 `src/lib/upstream/damage-type.ts` / `provider/nanoka/utils.ts`；工具箱只读 info，不再本地推导。
