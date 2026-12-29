# coconut-core API

纯函数伤害计算引擎。作用表、乘子、公式全部由调用方注册，内核不含任何游戏实体。

```ts
import { CoconutCore } from '@d4rkofficial/coconut-core'

const core = new CoconutCore().init(config)
const result = core.compute(table)
```

## `CoconutCore`

| 成员                                                 | 行为                                                                                                                                     |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `init(config: CoconutCoreConfig): this`              | 建立作用表与公式表。乘子 id 重复、公式链引用了未登记的乘子、链顺序与注册顺序不一致、公式输入未对应已登记的作用、目标字段或常量都当场抛错 |
| `compute(table: GeneralTable, options?): CoreResult` | 逐条算伤害。未 `init` 调用会抛错                                                                                                         |

`ComputeOptions`：`{ trace?: boolean | TraceOptions }`。开启后每段伤害都会附带 `contributions`。默认 `loo` 逐个摘除 Buff，代价是「每条伤害 × 每个生效 Buff」各重算一次；`shapley` 计算可加的公平分摊，小集合精确枚举、大集合用固定种子轨迹抽样。

## 现成配置

不想自己写注册表，就装工具箱导出的那一份（`@d4rkofficial/coconut-config`：作用、引用来源、乘子、
公式、面板维度、目标侧字段、常量，随工具箱发版更新），默认导出就是配置对象：

```sh
npm i https://github.com/d4rkOfficial/wuwa-afyg-tool/releases/latest/download/coconut-config.tgz
```

```ts
import { CoconutCore } from '@d4rkofficial/coconut-core'
import config from '@d4rkofficial/coconut-config'

const core = new CoconutCore().init(config)
```

## `CoconutCoreConfig`

| 字段            | 类型                        | 作用                                                 |
| --------------- | --------------------------- | ---------------------------------------------------- |
| `actions`       | `readonly BuffActionDef[]`  | 作用表：所有可被 Buff 写入的乘区与面板维度           |
| `refSources`    | `readonly RefSourceDef[]`   | 引用来源：转模与白值引用可读取的量                   |
| `multipliers`   | `readonly FormulaHandle[]`  | 乘子表，**数组顺序即合法链顺序**                     |
| `formulas`      | `readonly FormulaDef[]`     | 公式表：基值配方 + 有序乘子链 + 公式档位             |
| `panel?`        | `PanelConfig`               | 面板维度、白值取整与合计公式（维度省略则按作用推导） |
| `targetFields?` | `readonly TargetFieldDef[]` | 目标侧字段及其存储形态（`scalar`、`map`、`text`）    |
| `constants?`    | `readonly ConstantDef[]`    | 公式里 `const.<id>` 的来源（内核不预设常量名）       |
| `ratioZone?`    | `ActionId`                  | 「倍率追加」作用的 id（可省略 = 不追加）             |

## id 类型

| 类型        | 定义               | 覆盖位置                                                                                |
| ----------- | ------------------ | --------------------------------------------------------------------------------------- |
| `ActionId`  | `string \| symbol` | `BuffActionDef.id`、`RefSourceDef.id`、`BuffEffect.applyTo`、`StatRef.refStat`、乘子 id |
| `FormulaId` | `string \| symbol` | `FormulaDef.id`、`Damage.formula`                                                       |
| `BuffId`    | `string`           | `Buff.id`、`GeneralTable.global_buffs`、`Damage.activated_buffs`                        |

`inputs` 是取值选择器：作用 id（字符串或 symbol，直接读面板 `zones`）、`target.<字段或作用 id>`（读目标面板）、`const.<id>`（读注册的常量）。

## `BuffActionDef`

一个「作用」= Buff 的落点，同时也是面板的一个乘区。

| 字段            | 类型                                | 作用                                                                                                             |
| --------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `id`            | `ActionId`                          | 作用 id，即 `BuffEffect.applyTo` 与公式 `inputs` 里用的名字，也是 `panel.zones` 的键                             |
| `side`          | `'character' \| 'target'`           | 写入角色面板还是目标面板                                                                                         |
| `combine`       | `'sum' \| 'multiply'`               | 多次写入如何叠加：`sum` 相加，`multiply` 连乘（每项按 `1 + v/100`）                                              |
| `panel`         | `{ base?, flat?, pct?, total? }`    | 该作用写入面板的哪一维：`base` 写白值，`flat`、`pct` 参与合计公式，`total` 直接覆盖合计                          |
| `overridable`   | `boolean`                           | 是否接受 `write: 'override'`；为 `false` 时覆盖请求退化为相加                                                    |
| `init`          | `number`                            | 面板初值                                                                                                         |
| `initByProfile` | `Readonly<Record<string, number>>?` | 按公式档位覆盖初值；缺省时用 `init`                                                                              |
| `targetField?`  | `ActionId`                          | 目标侧落点：指向注册的 `TargetFieldDef.field`，写到 `scalars`、`maps`、`text`；未登记的字段退回写 `target.zones` |

展示名、展示分组、单位、是否内部作用、是否允许条件匹配、引用展示名等**不属于内核**：这些字段由调用方按 id
另存（工具箱里是 `src/knowledge/display/index.ts`）。

## `RefSourceDef`

| 字段        | 类型                                                     | 作用                                                                         |
| ----------- | -------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `id`        | `ActionId`                                               | 引用 id，即 `StatRef.refStat` 用的名字                                       |
| `get`       | `(panel: CharacterPanel, target: TargetPanel) => number` | 取值函数，按该段伤害当时的面板实时调用                                       |
| `writes?`   | `PanelDim`                                               | 该引用描述的面板维度，用于推导「哪些作用会改写它」                           |
| `readDeps?` | `readonly ActionId[]`                                    | 会改变该来源读数的「引用写入目标」作用，用于引用链的依赖排序；缺省为来源自身 |

## `FormulaHandle`（乘子）

`defineFormula(spec, compute)` 构造；`spec` 的 `inputs` 决定 `compute` 第一个参数里有哪些键。

| 字段      | 类型                                    | 作用                                                               |
| --------- | --------------------------------------- | ------------------------------------------------------------------ |
| `id`      | `FormulaId`                             | 乘子 id，公式 `chain` 里引用                                       |
| `inputs`  | `readonly string[]`                     | 取值来源：`target.<字段>`、`const.<键>`、其余按面板 `zones` 键读取 |
| `uses?`   | `readonly FormulaHandle[]`              | 把其它乘子当函数复用，注入为 `compute` 参数里的同名函数            |
| `compute` | `(resolved, ctx: FormulaCtx) => number` | 算乘子值                                                           |

乘子的展示名与展示形态同样不在内核里：调用方按 id 查自己的表（工具箱：`MULTIPLIER_META`）。

## `FormulaDef`（公式）

| 字段      | 类型                       | 作用                                                  |
| --------- | -------------------------- | ----------------------------------------------------- |
| `id`      | `FormulaId`                | 公式 id，即 `Damage.formula`                          |
| `base`    | `BaseRecipe`               | 基值怎么算，见下表                                    |
| `chain`   | `readonly FormulaHandle[]` | 有序乘子链，**必须按注册顺序排列**                    |
| `profile` | `string`                   | 公式档位；初值与 `onlyProfile` 生效范围按该字符串匹配 |

`BaseRecipe` 取值细节：

| kind                            | 基值                                                                      |
| ------------------------------- | ------------------------------------------------------------------------- |
| `{ kind: 'panelStat', dim? }`   | `panel.total[damage.base ?? dim ?? 第一个注册维度] × (倍率 + extraRatio)` |
| `{ kind: 'zone', id, round? }`  | `panel.zones[id] × (倍率 + extraRatio)`，`round` 时对结果取整             |
| `{ kind: 'targetStat', field }` | 目标侧字段值 × (倍率 + extraRatio)，倍率按纯数字解析                      |
| `{ kind: 'fixed' }`             | `Damage.value` 本身                                                       |

`extraRatio` = `panel.zones[ratioZone] / 100 × 段数`（未注册 `ratioZone` 时为 0）。

## `FormulaCtx`

| 字段          | 类型                               | 作用                                            |
| ------------- | ---------------------------------- | ----------------------------------------------- |
| `panel`       | `CharacterPanel`                   | 该段伤害的面板                                  |
| `target`      | `TargetPanel`                      | 该段伤害的目标面板                              |
| `element`     | `string`                           | 该段伤害的元素                                  |
| `damageTypes` | `string[]`                         | 已推导出的伤害类型                              |
| `consts`      | `Readonly<Record<string, number>>` | 公式内可读的常量，由注册的 `constants` 逐段算得 |

## `GeneralTable`

| 字段             | 类型                     | 作用                                   |
| ---------------- | ------------------------ | -------------------------------------- |
| `global_buffs`   | `readonly BuffId[]`      | 每条伤害都先应用的 Buff id，按顺序叠加 |
| `buffs`          | `readonly Buff[]`        | Buff 目录，落值只在这里存一次          |
| `damage_entries` | `readonly DamageEntry[]` | 伤害条目，按顺序逐条计算               |

## `Buff`

| 字段      | 类型                    | 作用                                            |
| --------- | ----------------------- | ----------------------------------------------- |
| `id`      | `BuffId`                | Buff id，`global_buffs`、`activated_buffs` 引用 |
| `effects` | `readonly BuffEffect[]` | 依次应用的落值                                  |
| `role?`   | `'stat'`                | 标记为基础数值贡献，不计入 `contributions`      |

## `BuffEffect`

| 字段           | 类型                  | 作用                                                           |
| -------------- | --------------------- | -------------------------------------------------------------- |
| `applyTo`      | `ActionId`            | 作用 id；未登记的作用在 `compute` 时抛错                       |
| `value`        | `string \| StatRef`   | 字面数值，或转模引用（只支持 `write: 'add'`）                  |
| `write?`       | `'add' \| 'override'` | 默认 `add`；`override` 覆盖该乘区，受 `overridable` 约束       |
| `onlyProfile?` | `string`              | 只在指定公式档位下生效；未填写则写入所有档位                   |
| `element?`     | `string`              | `map` 类目标侧字段的分组键，写入 `target.maps[field][element]` |

## `StatRef`

| 字段          | 类型       | 作用                                                  |
| ------------- | ---------- | ----------------------------------------------------- |
| `refStat`     | `ActionId` | 引用来源 id                                           |
| `baseLine`    | `number`   | 扣减的基线，常用于「超过某值的部分才转模」            |
| `sourceUnit`  | `string`   | 来源单位，`'%'` 会先除以 100                          |
| `targetUnit`  | `string`   | 目标单位，`'%'` 会再乘 100                            |
| `lowerLimit?` | `number`   | 转模结果下限；缺省不限制                              |
| `Upperlimit?` | `number`   | 转模结果上限；缺省不限制（字段名大写 `U` 是历史拼写） |
| `sourceSlot?` | `number`   | 读取哪个角色槽位；缺省为伤害的 `slot`                 |
| `pct?`        | `number`   | 线性换算百分比，缺省 100                              |
| `discrete?`   | `boolean`  | 使用离散档位换算                                      |
| `divisor?`    | `number`   | 离散档长，缺省 1                                      |
| `multiplier?` | `number`   | 每档倍率，缺省 0                                      |

`StatRef` 只支持 `write: 'add'`；引用来源、作用或角色槽位未登记时在 `compute` 时抛错。引用按 `RefSourceDef.readDeps` 做跨槽位依赖排序，环内读取分量开始前的面板快照；每条引用写入后重算对应槽位的面板合计。

## `Damage`、`DamageEntry`

| 字段              | 类型                | 作用                                                                    |
| ----------------- | ------------------- | ----------------------------------------------------------------------- |
| `value`           | `string`            | 倍率串，`'250%'` = 2.5；`fixed` 公式下是固定伤害值                      |
| `base?`           | `string`            | 基值取面板哪一维（`atk`、`hp`、`def`），缺省为第一个面板维度            |
| `hits?`           | `number`            | 段数，缺省 1；`value` 是全部段数合计倍率，`extraRatio` 按段数放大       |
| `activated_buffs` | `readonly BuffId[]` | 这一段生效的 Buff id，条件由调用方判定；未登记的 id 在 `compute` 时抛错 |
| `element`         | `string`            | 元素                                                                    |
| `formula`         | `FormulaId`         | 公式 id                                                                 |
| `slot?`           | `number`            | 出伤角色槽位，缺省 0                                                    |
| `slotProfiles?`   | `readonly string[]` | 各角色槽位的公式档位；缺省为单槽位 `[formula.profile]`                  |

`DamageEntry`：`{ source: string, damages: Damage[] }`，`source` 原样进结果。

## `CoreResult`、`DamageResult`

| 字段                      | 类型                 | 作用                             |
| ------------------------- | -------------------- | -------------------------------- |
| `total`                   | `number`             | 各段 `expected` 之和             |
| `damages`                 | `DamageResult[]`     | 每段伤害一条，顺序与表内条目一致 |
| `damages[].entryIndex`    | `number`             | 来源条目下标                     |
| `damages[].damageIndex`   | `number`             | 条目内下标                       |
| `damages[].source`        | `string`             | 条目 `source`                    |
| `damages[].element`       | `string`             | 元素                             |
| `damages[].formula`       | `FormulaId`          | 公式 id                          |
| `damages[].baseValue`     | `number`             | 基值                             |
| `damages[].expectedRaw`   | `number`             | 基值 × 乘子积，未取整            |
| `damages[].expected`      | `number`             | `Math.round(expectedRaw)`        |
| `damages[].multipliers`   | `MultiplierZone[]`   | 乘区明细，顺序即乘子链顺序       |
| `damages[].panel`         | `CharacterPanel`     | 该段的面板                       |
| `damages[].target`        | `TargetPanel`        | 该段的目标面板                   |
| `damages[].contributions` | `BuffContribution[]` | 仅开启 `trace` 时有值            |

## `MultiplierZone`

| 字段    | 类型       | 作用         |
| ------- | ---------- | ------------ |
| `id`    | `ActionId` | 乘子 id      |
| `value` | `number`   | 该乘子的数值 |

结果里**只有 id 与数值**：展示名与展示形态（`delta`、`factor`、`deltaWhenActive`）由调用方按 id 决定。

## `BuffContribution`

| 字段            | 类型                 | 作用                                                                    |
| --------------- | -------------------- | ----------------------------------------------------------------------- |
| `buffId`        | `string`             | Buff id                                                                 |
| `applyTo`       | `ActionId[]`         | 该 Buff 的全部作用 id                                                   |
| `deltaExpected` | `number`             | `loo`：摘掉它后取整期望的差值；`shapley`：对 `expectedRaw` 贡献的取整值 |
| `deltaRaw`      | `number`             | 对 `expectedRaw` 的贡献；`shapley` 下各条之和等于总增量                 |
| `share`         | `number`             | `loo`：`deltaExpected / expected`；`shapley`：`deltaRaw / expectedRaw`  |
| `mode`          | `'loo' \| 'shapley'` | 本次归因模式                                                            |
| `stdErr?`       | `number`             | `shapley` 抽样模式下 `deltaRaw` 的标准误                                |
| `samples?`      | `number`             | `shapley` 抽样模式使用的排列样本数                                      |

`loo` 是逐项摘除后的差值，按取整后的 `expected` 计算，各条不可相加，小 Buff 可能得到 0。`shapley` 按 `expectedRaw` 分摊，`deltaRaw` 可相加；玩家集合只含非 `role: 'stat'` 的生效 Buff。`TraceOptions` 支持 `mode`、`exactUpTo`、`samples`、`seed`。

## `CharacterPanel`、`TargetPanel`

| 类型             | 字段      | 作用                                                 |
| ---------------- | --------- | ---------------------------------------------------- |
| `CharacterPanel` | `zones`   | 各作用 id → 累计值（键可为 string 或 symbol）        |
|                  | `base`    | 各面板维度的白值（维度来自 `panel.dims` 或作用声明） |
|                  | `total`   | 各面板维度的合计                                     |
| `TargetPanel`    | `scalars` | `scalar` 类目标侧字段 → 数值                         |
|                  | `maps`    | `map` 类目标侧字段 → 分组键 → 数值                   |
|                  | `text`    | `text` 类目标侧字段 → 字符串                         |
|                  | `zones`   | 目标侧作用的累计值                                   |

面板由表内 Buff 逐段重算，顺序固定：按槽位写入字面值 → 白值取整（`panel.rounding`）→ 重算合计 → 跨槽位转模引用（按依赖排序，每项后重算对应槽位）→ `override` 覆盖。合计怎么算由注册的 `panel.aggregate({ base, flat, pct })` 决定（工具箱注册的是
`base + round(flat + base × pct / 100)`）。

## 导出

值：`CoconutCore` `shapleyValues` `singleLossValues` `partialDerivativeValues` `defaultEpsilonOf`。类型：`ActionId` `ActionRegistry` `ActionCombine` `ActionSide` `Buff`
`BuffActionDef` `BuffContribution` `BuffEffect` `BuffId` `BuffRole` `BuffValue` `BuffWrite`
`CalculationFormula` `CharacterPanel` `ComputeOptions` `CoconutCoreConfig` `ConstantDef` `CoreResult`
`Damage` `DamageEntry` `DamageResult` `ElementEnum` `FormulaCtx` `FormulaDef` `FormulaHandle`
`FormulaId` `FormulaProfile` `FormulaRegistry` `GeneralTable` `MultiplierDef` `MultiplierZone`
`PanelConfig` `PanelDim` `PanelRounding` `PartialDerivativeOptions` `RefSourceDef`
`ShapleyOptions` `ShapleyResult` `SingleLossOptions` `Stat` `StatRef` `TargetFieldDef`
`TargetFieldKind` `TargetPanel` `TraceMode` `TraceOptions`。
