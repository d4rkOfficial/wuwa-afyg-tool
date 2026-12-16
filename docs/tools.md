# 工具文档（AI 助手、WS 远程接管共用）

> 本文档由 [`scripts/generate-tools-doc.mjs`](../scripts/generate-tools-doc.mjs) 从工具源码自动生成，共 **24** 个工具。
> 新增、修改工具后请重跑：`node scripts/generate-tools-doc.mjs`

AI 助手与 WS 远程接管（`#websocket=`）共用同一套工具注册表与执行引擎。

工具按六类组织：当前工程操作、笔记与脚本、Agent 相关、工坊、绘制、工程管理、词条集、设置。

声明 `requires` 的工具依赖宿主能力（askUser、drawHtml、runSubagent）：能力缺失时既不进工具清单，直接执行也被拒。

## 当前工程操作

### `phase`

感知当前工程所处阶段并切换阶段。阶段顺序：team（编队）→ timeline（排轴）→ buff（增益）→ calculation（拉表）→ config（配置）→ result（结果页）。当前阶段 = 顺序中第一个未锁定的阶段（前面都已锁定、后面都未锁定；全部锁定时为结果页）。action=status 只读取当前阶段与各阶段锁定情况；action=next 锁定当前阶段并切到下一阶段（当前为 config 时切到结果页）；action=prev 解锁上一阶段并切回上一阶段。阶段锁定会阻止后续阶段的写操作，因此写数据前先确认当前阶段。

| 参数     | 必填 | 类型                         | 说明                                                                                  |
| -------- | ---- | ---------------------------- | ------------------------------------------------------------------------------------- |
| `action` | 否   | string（status、next、prev） | status=读取当前阶段（默认）；next=锁定当前阶段并切到下一阶段；prev=解锁上一阶段并切回 |

### `team`

读取或修改当前编队。action=get 读取三个槽位的角色、武器、共鸣链（0-6）、武器精炼（0-5）、触发套装与首位声骸；action=catalog 查询可选角色、武器、声骸、套装的准确名称（可带 type 与 query 过滤）；action=recommended_weapons 查询角色推荐武器；action=set 修改一个槽位（slot 1-3），可同时、分别传 character（空串清空）、weapon（空串清空，须与角色武器类型匹配）、chain（0-6）、refinement（0-5）、firstEcho（空串清空）、triggerSets（[{name,pieces}] 整体覆盖，5 件套会自动附带同套 2 件，总有效件数 ≤5）。**编队不完整时先配角色与武器**；链、阶变更可随 team=set 一起写，效果等同条件配置。

| 参数            | 必填 | 类型                                                 | 说明                                 |
| --------------- | ---- | ---------------------------------------------------- | ------------------------------------ |
| `action`        | 否   | string（get、catalog、recommended_weapons、set）     | 操作类型（默认 get）                 |
| `type`          | 否   | string（characters、weapons、echoes、echoSets、all） | catalog 时可选的实体类型（默认 all） |
| `query`         | 否   | string                                               | catalog 时按名称子串过滤             |
| `characterName` | 否   | string                                               | recommended_weapons 时的角色名       |
| `slot`          | 否   | number                                               | set 时的槽位 1-3                     |
| `character`     | 否   | string、null                                         | set 时的角色名；空串或 null 清空槽位 |
| `weapon`        | 否   | string、null                                         | set 时的武器名；空串或 null 清空     |
| `chain`         | 否   | number                                               | set 时的共鸣链 0-6                   |
| `refinement`    | 否   | number                                               | set 时的武器精炼 0-5                 |
| `firstEcho`     | 否   | string、null                                         | set 时的首位声骸名；空串或 null 清空 |
| `triggerSets`   | 否   | array                                                | set 时的触发套装整体覆盖列表         |

### `config`

读取或修改当前工程配装配置（config 阶段）。action=get 读取每个角色 5 个声骸的 cost、主词条、副词条与敌人配置；action=set_echo_cost 设置某角色（char 1-3）某个声骸位（slot 1-5）的 cost（3、4/5；改 cost 会重置该声骸主词条）；action=set_main_stat 设置主词条 label（不传 value 用满级默认值，空串清空；可选 label 与 cost 有关）；action=add_substat 追加副词条 label（可选 value，默认中档值）；action=remove_substat 按 idx（0 起）移除副词条；action=update_substat 修改副词条 idx 的数值；action=set_enemy 修改敌人配置（level 等级、defense 防御、dmgReduction 减伤百分比、type 为 BOSS、精英怪、小怪，可同时给多项）；action=set_resistance 修改某元素抗性（element 与 value 百分比数值）。**角色优先使用标准 14 词条**，可用 manage_substat(action="apply", character=…, name="标准14词条") 套用；怪物一般沿用默认不改。

| 参数        | 必填 | 类型                                                                                                                | 说明                                                              |
| ----------- | ---- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `action`    | 否   | string（get、set_echo_cost、set_main_stat、add_substat、remove_substat、update_substat、set_enemy、set_resistance） | 操作类型（默认 get）                                              |
| `projectId` | 否   | string                                                                                                              | get 时可跨工程只读的工程 id（不切换当前工程）                     |
| `char`      | 否   | number                                                                                                              | 角色槽位 1-3                                                      |
| `slot`      | 否   | number                                                                                                              | 声骸位 1-5                                                        |
| `cost`      | 否   | number                                                                                                              | 声骸 cost：3、4/5                                                 |
| `label`     | 否   | string                                                                                                              | 主词条或副词条名称                                                |
| `value`     | 否   | number                                                                                                              | 数值（主词条、副词条数值或抗性百分比）                            |
| `idx`       | 否   | number                                                                                                              | 副词条下标（从 0 开始）                                           |
| `key`       | 否   | string（level、defense、dmgReduction、type）                                                                        | set_enemy 的单字段写法（也支持 enemy 对象）                       |
| `enemy`     | 否   | object                                                                                                              | set_enemy 的批量写法，可含 level、defense、dmgReduction、type     |
| `element`   | 否   | string                                                                                                              | set_resistance 的元素名：物理、冷凝、热熔、导电、气动、衍射、湮灭 |

### `timeline`

读取或编辑当前工程排轴（timeline 阶段）。排轴用**短索引**定位：每行行首方括号里的 5 位 token（如 [块 xlm8n]、[线 jidwl]）由内部 id 派生，移动、删除其它项不会改变，所有 block、line、target 参数都填它。action=get 按排轴顺序返回全部操作块、参考线与绑定关系（format=text 默认，json 返回结构化 item 含 pos）；action=add_block 在 track（1-3）追加操作块（key 可用 普攻、重击、闪避、跳跃、共鸣技能、共鸣解放、声骸技能、谐度破坏 或 Q、E、R、F、T 等字母，desc 可空）；action=update_block 改 block 的 key 或 special（none、intro、switchback 变奏入场或切回）；action=remove_block 删除操作块；action=move_block 把 block 移到 position（{pos: 排轴坐标} 或 {anchor: 块短索引, side: before、after, offset?}）；action=add_ref_line 追加参考线；action=move_ref_line 移动 line（左边界起点不可移动，结束线可移动）；action=remove_ref_line 删除参考线（左右边界锚点不可删）；action=timings 查看时间记点；action=enable_timing、disable_timing 启用或禁用参考线记点；action=set_timing 设置已启用记点秒数（mode=auto 按命名自动推导，mode=custom 用 seconds，负数、空清除为 null 未填写）；action=undo、redo 撤销或重做排轴操作；action=format 自动格式化全轴；action=reflow 重排某轨道（track）消除重叠。排轴位置 pos 只是定位坐标、不代表秒数；参考线时间优先取有效记点，否则按命名推导。

| 参数        | 必填 | 类型                                                                                                                                                                                           | 说明                                      |
| ----------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `action`    | 否   | string（get、add_block、update_block、remove_block、move_block、add_ref_line、move_ref_line、remove_ref_line、timings、enable_timing、disable_timing、set_timing、undo、redo、format、reflow） | 操作类型（默认 get）                      |
| `projectId` | 否   | string                                                                                                                                                                                         | get、timings 时跨工程只读的工程 id        |
| `format`    | 否   | string（text、json）                                                                                                                                                                           | get 输出格式（默认 text）                 |
| `track`     | 否   | number                                                                                                                                                                                         | 轨道 1-3                                  |
| `key`       | 否   | string                                                                                                                                                                                         | 按键名                                    |
| `desc`      | 否   | string                                                                                                                                                                                         | 操作块描述                                |
| `block`     | 否   | string                                                                                                                                                                                         | 操作块短索引                              |
| `special`   | 否   | string（none、intro、switchback）                                                                                                                                                              | 变奏标记                                  |
| `position`  | 否   | object                                                                                                                                                                                         | 移动位置：{pos} 或 {anchor, side, offset} |
| `line`      | 否   | string                                                                                                                                                                                         | 参考线短索引                              |
| `mode`      | 否   | string（auto、custom）                                                                                                                                                                         | set_timing 模式                           |
| `seconds`   | 否   | number                                                                                                                                                                                         | set_timing custom 秒数（≥0）              |

### `timeline_damage`

读取或修改排轴上的伤害绑定与非直伤（timeline 阶段）。action=damage_list 列出每个已绑定伤害的倍率明细（按排轴顺序，行首编号仅用于阅读）；action=bindings 列出每个操作块、参考线绑定的直伤 hitKey 与非直伤条目（定位解绑、修改用）；action=char_skills 查询某角色可用命中名（character 必填；含角色技能、声骸技能、自定义直伤）；action=custom_hits 列出自定义倍率；action=add_custom_hit 新建自定义直伤（character, name, flatValue、pctValue 至少一个 >0, pctUnit, element, hits, damageTypes 至少 1 个）；action=update_custom_hit 按 character+hitName 修改（可改 newName、flatValue、pctValue、pctUnit、element、hits、damageTypes）；action=remove_custom_hit 删除；action=non_direct_options 获取可绑定的非直伤名称（谐度破坏、震谐响应、骇破响应、恒谐响应、各类效应、电磁爆发）；action=bind 把直伤命中列表 hits:[{character, hitName, hits?}] 整体绑定到 target（操作块或参考线短索引，targetType=block 默认、refLine）；action=bind_non_direct 把非直伤 entries:[{name, layers?, responders?}] 整体绑定到 target；action=unbind 解绑一条直伤（target, hit=hitKey）；action=update_hit 修改一条直伤的倍率、属性、段数（基础类型不可变，否则会改变条目 id）；action=clear_target 清空目标全部伤害绑定。**拉表前先把每条伤害绑定好，并将所有链所有阶的 buff 都绑定，不要因为当前条件不满足就不绑。**

| 参数          | 必填 | 类型                                                                                                                                                                                         | 说明                                                                         |
| ------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `action`      | 否   | string（damage_list、bindings、char_skills、custom_hits、add_custom_hit、update_custom_hit、remove_custom_hit、non_direct_options、bind、bind_non_direct、unbind、update_hit、clear_target） | 操作类型（默认 damage_list）                                                 |
| `targetType`  | 否   | string（block、refLine）                                                                                                                                                                     | 目标类型（默认 block）                                                       |
| `target`      | 否   | string                                                                                                                                                                                       | 目标短索引（操作块或参考线）                                                 |
| `block`       | 否   | string                                                                                                                                                                                       | target 的兼容别名                                                            |
| `character`   | 否   | string                                                                                                                                                                                       | 角色名                                                                       |
| `hitName`     | 否   | string                                                                                                                                                                                       | 命中名、自定义倍率当前名称                                                   |
| `newName`     | 否   | string                                                                                                                                                                                       | 自定义倍率新名称                                                             |
| `name`        | 否   | string                                                                                                                                                                                       | 自定义倍率名、非直伤名                                                       |
| `flatValue`   | 否   | number                                                                                                                                                                                       | 固定值                                                                       |
| `pctValue`    | 否   | number                                                                                                                                                                                       | 百分比数值                                                                   |
| `pctUnit`     | 否   | string（...PCT_UNITS）                                                                                                                                                                       | 百分比单位                                                                   |
| `element`     | 否   | string（物理、冷凝、热熔、导电、气动、衍射、湮灭）                                                                                                                                           | 伤害属性                                                                     |
| `hits`        | 否   | array、number                                                                                                                                                                                | bind 时为直伤命中列表 [{character, hitName, hits?}]；update_hit 时为段数整数 |
| `damageTypes` | 否   | array                                                                                                                                                                                        | 自定义倍率的伤害类型（至少 1 个）                                            |
| `hit`         | 否   | string                                                                                                                                                                                       | unbind、update_hit 的 hitKey（见 bindings）                                  |
| `ratio`       | 否   | string                                                                                                                                                                                       | update_hit 的新倍率串                                                        |
| `entries`     | 否   | array                                                                                                                                                                                        | bind_non_direct 的非直伤条目列表                                             |

### `buff`

读取或管理当前工程的 Buff 配置与 Buff 文件夹（buff 阶段）。action=list 列出全部工程 Buff 配置（每项含序号 no、名称、作用范围、是否全局、规则、乘区条数；可传 zoneId 只筛选含该乘区的配置）；action=detail 查看某条配置完整详情（zones 乘区列表、引用、条件、rules、绑定的伤害条目）；action=create 新建空 Buff 配置（name）；action=rename 重命名（buffConf,name）；action=duplicate 复制（buffConf,customName?）；action=delete 删除（buffConf，会清理其所有条目绑定）；action=set_zone 设置乘区数值（buffConf,zoneId,value,override?；zoneId 不存在会自动创建；override=true 表示覆盖其它 Buff 同乘区）；action=set_zone_ref 设置乘区引用转模（buffConf,zoneId,ref 对象或 null 清除；ref 含 targetZoneId、pct、characterIdx(1-3)/threshold、lower、upper、discrete、divisor、multiplier）；action=remove_zone 删除乘区；action=set_zone_condition 设置乘区级条件（condition 仅 elements、damageTypes，类内或、类间与；传 null 清除）；action=get_zone_condition 读取乘区级条件；action=set_rules 设置整块 Buff 规则（rules 数组或 null 清除；规则类型 chain、refinement、damageNameRegex、zoneCompare、enemyType、buffActive，全部 AND、同类只能一条）；action=set_scope 设置作用范围（all=通用含效应，或槽位数组 [1,3]；[1,2,3] 为全队不含效应）；action=import 从主页 Buff 集导入实体（entityType: character、weapon、echo、1set、2set、3set、4set、5set，entityName）；action=tree 查看 Buff 文件夹树（global、nonGlobal）；action=folder_create（name,tabs? tab=global、nonGlobal，parentFolderId?）、folder_rename（folderId,name）、folder_delete（folderId）、folder_move（nodeId,targetFolderId?）、folder_reorder（folderId,delta=±1）。支持的乘区 id：atkFlat、atkPct、hpFlat、hpPct、defFlat、defPct、recharge、offTuneBuildupRate、critRate、critDmg、bonusDmg、deepenDmg、dmgTakenInc、finalDmg、specialFinal1、specialFinal2、extraRatio、defDown、resDown、resPen、defPen、dmgRedPen、enemyDmgReduction、effectCoeff、tuneBreakBoost、enemyCoeff、tuneStrainLayer、unisonBoonLayer；旧 id customFinalDmg、customFinalDmgMul 自动重映射。**不理解某个 Buff 的效果或条件时，用 workshop_game(action="info") / workshop_data 查实体文案，不要臆测。**

| 参数             | 必填 | 类型                                                                                                                                                                                                                                                 | 说明                                            |
| ---------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `action`         | 否   | string（list、detail、create、rename、duplicate、delete、set_zone、set_zone_ref、remove_zone、set_zone_condition、get_zone_condition、set_rules、set_scope、import、tree、folder_create、folder_rename、folder_delete、folder_move、folder_reorder） | 操作类型（默认 list）                           |
| `buffConf`       | 否   | number、string                                                                                                                                                                                                                                       | 工程 Buff 配置序号（从 1 开始）或 id            |
| `name`           | 否   | string                                                                                                                                                                                                                                               | Buff 配置名称、文件夹名                         |
| `customName`     | 否   | string                                                                                                                                                                                                                                               | duplicate 的新名称                              |
| `zoneId`         | 否   | string                                                                                                                                                                                                                                               | 乘区 id（支持旧 id 重映射）                     |
| `value`          | 否   | number                                                                                                                                                                                                                                               | 数值                                            |
| `override`       | 否   | boolean                                                                                                                                                                                                                                              | 是否覆盖其它 Buff 同乘区                        |
| `ref`            | 否   | object、null                                                                                                                                                                                                                                         | 引用转模定义或 null 清除                        |
| `condition`      | 否   | object、null                                                                                                                                                                                                                                         | 乘区级条件（elements、damageTypes）或 null 清除 |
| `rules`          | 否   | array、null                                                                                                                                                                                                                                          | Buff 级规则数组或 null 清除                     |
| `scope`          | 否   | string、array                                                                                                                                                                                                                                        | "all" 或槽位数组 [1-3]                          |
| `entityType`     | 否   | string                                                                                                                                                                                                                                               | import 的实体类型                               |
| `entityName`     | 否   | string                                                                                                                                                                                                                                               | import 的实体名                                 |
| `tab`            | 否   | string（global、nonGlobal）                                                                                                                                                                                                                          | folder_create 的页签                            |
| `parentFolderId` | 否   | string                                                                                                                                                                                                                                               | folder_create 的父文件夹 id                     |
| `folderId`       | 否   | string                                                                                                                                                                                                                                               | 文件夹 id                                       |
| `nodeId`         | 否   | string                                                                                                                                                                                                                                               | folder_move 的节点 id（文件夹或 Buff）          |
| `targetFolderId` | 否   | string                                                                                                                                                                                                                                               | folder_move 的目标文件夹 id（省略=根）          |
| `delta`          | 否   | number                                                                                                                                                                                                                                               | folder_reorder 的 -1 上移、1 下移               |

### `table`

读取或修改当前工程拉表（calculation 阶段）。action=entries 获取伤害条目（按时间轴顺序，每项含序号 no、id、角色、显示名、倍率、属性、伤害类型、已绑 Buff 名）；action=rename_entry 修改伤害条目显示名（entry,name，空串恢复默认）；action=bind_buff 把一条工程 Buff 配置绑定到伤害条目（entry,buffConf 都填序号）；action=unbind_buff 解除绑定（entry,buffConf）；action=buff_sources 查看该条目受哪些跨角色 Buff 影响以及是否已绑定（entry）；action=history 查看撤销、重做状态；action=undo、action=redo 撤销或重做表格变更（只回退表格，不动排轴与词条）。**批量绑定建议在 script 里写代码循环调用本工具**；所有链所有阶的 Buff 都要绑定，不要因为条件不满足就不绑。

| 参数       | 必填 | 类型                                                                                       | 说明                                    |
| ---------- | ---- | ------------------------------------------------------------------------------------------ | --------------------------------------- |
| `action`   | 否   | string（entries、rename_entry、bind_buff、unbind_buff、buff_sources、history、undo、redo） | 操作类型（默认 entries）                |
| `entry`    | 否   | number、string                                                                             | 伤害条目序号（1 起）或 id               |
| `name`     | 否   | string                                                                                     | rename_entry 的新显示名（空串恢复默认） |
| `buffConf` | 否   | number、string                                                                             | 工程 Buff 配置序号（1 起）或 id         |

### `result`

读取当前或指定工程的计算结果。action=summary 返回伤害结果摘要：每项含 id、显示名、角色、属性、段数、总伤害、单段伤害，以及全队总伤害；可用 summaryOnly=true 只取总计、groupBy="character" 按角色汇总、character 只统计某角色；action=breakdown 查询单条伤害的完整乘区溯源（entryId 来自 summary，返回每段伤害与各乘区数值、来源、贡献、倍率因子拆解）；action=analysis 返回数据分析：总伤害、DPS、各角色占比、直伤类型占比、分段 DPS、三种副词条贡献算法与标准 14 词分、各 Buff 对角色直伤的移除损失贡献。projectId 可选，传了只读该工程且不切换当前工程。**完成拉表后让用户验收结果前先读 summary、analysis 核对。**

| 参数          | 必填 | 类型                                   | 说明                                        |
| ------------- | ---- | -------------------------------------- | ------------------------------------------- |
| `action`      | 否   | string（summary、breakdown、analysis） | 操作类型（默认 summary）                    |
| `projectId`   | 否   | string                                 | 可选：跨工程只读的工程 id（不切换当前工程） |
| `summaryOnly` | 否   | boolean                                | summary 时只返回总计                        |
| `groupBy`     | 否   | string（entry、character）             | summary 聚合方式（默认 entry）              |
| `character`   | 否   | string                                 | summary 时只统计该角色（按显示名精确匹配）  |
| `entryId`     | 否   | string                                 | breakdown 的伤害条目 id                     |

## 笔记与脚本

### `note`

读写 Agent 笔记 KV（默认临时笔记，仅当前对话内存有效；scope="persist" 才写入持久化笔记，首次持久化会请求用户同意）。用于存储用户偏好、命名口径、长任务备忘、从资料确认的结论等。action=list 列出临时与持久化笔记（可用 scope 只列一侧）；action=get 读取一条（key，scope 省略时先查临时再查持久化）；action=set 写入（key,value,scope 默认 temp；value 可为字符串或 JSON 值）；action=delete 删除一条（key,scope 默认 temp）；action=clear 清空一侧（scope 默认 temp；持久化需同意）。**默认用临时笔记；只有用户明确要求或用户同意持久化时才用 persist。**

| 参数     | 必填 | 类型                                         | 说明                                                      |
| -------- | ---- | -------------------------------------------- | --------------------------------------------------------- |
| `action` | 否   | string（list、get、set、delete、clear）      | 操作类型（默认 list）                                     |
| `key`    | 否   | string                                       | 笔记键名                                                  |
| `value`  | 否   | string、number、boolean、object、array、null | set 时保存的值                                            |
| `scope`  | 否   | string（temp、persist）                      | 笔记范围：temp 临时（默认）、persist 持久化（需用户同意） |

### `script`

在当前 JS 脚本运行环境（隔离 Worker）里运行脚本、保存复用函数（默认临时；scope="persist" 保存的片段会持久化，首次需用户同意）。脚本跨调用保留 globalThis，可定义函数并复用；脚本里所有可用工具都注入为全局函数（也可用 tools.xxx），用 await 调用并直接拿 data（失败 throw），可写顶层 await 与 return 返回结果；console.log 日志会一并回传；运行环境没有 DOM、网络、存储和密钥。action=run 执行 code（可用之前 save 的片段；上限 20000 字符输出、120 秒超时、50 次工具调用，目标（goal）进行中时不限工具调用次数）；action=save 保存可复用片段（name,code,scope 默认 temp）；action=get 读取片段（name,scope 可省略）；action=list 查看临时、持久化片段和运行状态；action=delete 删除片段（name,scope）；action=clear 清空片段（scope 默认 temp，持久化需同意）。**做批量计算、批量绑定 buff、批量配置时优先写 JS 代码在脚本里处理，而不是逐条调用工具。**

| 参数     | 必填 | 类型                                          | 说明                                                      |
| -------- | ---- | --------------------------------------------- | --------------------------------------------------------- |
| `action` | 否   | string（run、save、get、list、delete、clear） | 操作类型（默认 run）                                      |
| `code`   | 否   | string                                        | run 时执行的 JS 脚本、save 时的函数片段源码               |
| `name`   | 否   | string                                        | save、get、delete 的片段名                                |
| `scope`  | 否   | string（temp、persist）                       | 片段范围：temp 临时（默认）、persist 持久化（需用户同意） |

## Agent 相关

### `set_summary`

更新「当前工作摘要」——显示在助手头部、给用户看的一句话。每轮开始或工作阶段变化时调用：用一句话概括正在做什么、进行到哪一步（建议 10~30 字）。它是给用户看的进度说明，不要写寒暄或结论；仍在做同一件事就沿用。传空串清空。

| 参数      | 必填   | 类型   | 说明           |
| --------- | ------ | ------ | -------------- |
| `summary` | **是** | string | 一句话工作摘要 |

### `set_goal`

设置或结束当前目标（goal）。设置后目标处于激活状态：当你在一次回复中停止调用工具但目标未完成时，系统会自动追加「继续推进」提示，直到你调用 status="done" 结束，因此适合多步骤任务（例如用户用文字描述整条轴并要求完成拉表）。用法：status="active"（默认）并传 text 设置、更新目标；status="done" 表示整个目标已经完成并停止自动继续；status="clear" 清空目标。**目标完成时务必调用 status="done"**，不要无限自动继续。

| 参数     | 必填 | 类型                          | 说明                                               |
| -------- | ---- | ----------------------------- | -------------------------------------------------- |
| `text`   | 否   | string                        | 目标正文（设置、更新目标时填写）                   |
| `status` | 否   | string（active、done、clear） | active=设置、保持激活；done=完成并停止；clear=清空 |

### `manage_memory`

管理你自己的上下文记忆。action=status 查看当前上下文分段（名称、启用、字符数、估算 token、占比）、用量、禁用的分段、最近一次压缩记录、工作摘要与目标；action=compact 压缩历史（把较旧历史交给模型摘要成一段系统提示并替换，失败会报错且不改历史）；action=toggle_segment 临时启用、禁用一个上下文分段（segmentId 见 status 返回，enabled=false 表示后续请求不注入该段）；action=reset_segments 恢复全部临时禁用的分段。

| 参数        | 必填 | 类型                                                      | 说明                                                                                                                 |
| ----------- | ---- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `action`    | 否   | string（status、compact、toggle_segment、reset_segments） | 操作类型（默认 status）                                                                                              |
| `segmentId` | 否   | string                                                    | toggle_segment 的分段 id（persona、passiveSkills、activeSkills、context、workSummary、goal、changes、history、user） |
| `enabled`   | 否   | boolean                                                   | toggle_segment 时 true=启用，false=禁用                                                                              |

### `subagent`

管理子代理（独立上下文的代理）：它们只看到你传入的 prompt 与 context，工具调用与中间过程不会污染你的上下文，只把最终结果返回给你。action=run 同步运行一个子代理并返回最终结果（prompt 必填，context 可选：把子代理需要知道的项目状态、资料粘贴进来，allowTools 可限制可用工具名，maxRounds 可限制工具轮次）；action=start 后台启动一个子代理并立即返回 id；action=status 查看全部或某个 id 的状态、结果；action=wait 等待指定 id（省略等全部运行中的）完成并返回结果；action=cancel 取消运行中的子代理；action=close 移除已结束的子代理记录（运行中的会先取消）；action=list 列出全部子代理。最多同时运行 4 个子代理。**适合把独立查证、批量计算、资料整理等子任务委托出去以节省上下文；子代理不会替你向用户提问，也不会修改聊天绘制块。**

| 参数         | 必填 | 类型                                                    | 说明                                                           |
| ------------ | ---- | ------------------------------------------------------- | -------------------------------------------------------------- |
| `action`     | 否   | string（run、start、status、wait、cancel、close、list） | 操作类型（默认 run）                                           |
| `prompt`     | 否   | string                                                  | 子代理任务说明（必须自包含；子代理看不到当前对话）             |
| `context`    | 否   | string                                                  | 可选：提供给子代理的额外上下文（项目状态、资料、约束等）       |
| `allowTools` | 否   | array                                                   | 可选：限制子代理只能使用的工具名列表；省略则继承当前大部分工具 |
| `maxRounds`  | 否   | number                                                  | 可选：子代理工具轮次上限                                       |
| `name`       | 否   | string                                                  | 可选：子代理名称                                               |
| `id`         | 否   | string                                                  | status、wait、cancel、close 的子代理 id                        |

### `ask_user`

向用户提出一组**填空题**（只支持填空题，不要问是否题，也不要出单选题、多选题；需要多行结构化填写时改用 ask_table）。参数 questions:[{id?, question, description?, placeholder?, required?}]，最多 20 题；用户逐题填写后一次性返回 answers:[{id, question, answer, skipped}] 与 submitted；用户放弃时 submitted=false。适合询问只有用户才知道的事实、偏好、名称、数值口径等；能自己查到的先用工具查。

| 参数          | 必填   | 类型   | 说明                 |
| ------------- | ------ | ------ | -------------------- |
| `title`       | 否     | string | 整组问题标题         |
| `description` | 否     | string | 为什么问这些（可选） |
| `questions`   | **是** | array  |                      |

### `ask_table`

向用户丢出一张**待填表格**（最多 10 行、3 列），适合一次性收集结构化信息或让用户补齐、修正已知表格。参数 columns 为列名数组（1-3 列），rows 为初始行（1-10 行，每行最多 3 个单元格字符串；可预填已知内容，留空让用户补全）。用户提交后返回 columns 与填写后的 rows（submitted=false 表示用户放弃）。不要用它问是否题；普通少量填空题用 ask_user。

| 参数          | 必填   | 类型   | 说明                                   |
| ------------- | ------ | ------ | -------------------------------------- |
| `title`       | 否     | string | 表格标题                               |
| `description` | 否     | string | 填写说明（可选）                       |
| `columns`     | **是** | array  | 列名（1-3 列）                         |
| `rows`        | 否     | array  | 初始行（1-10 行，每行最多 3 个单元格） |

## 工坊

### `workshop_projects`

工坊工程接口与分享源管理。action=sources 查看已配置的分享源（工坊实例）与当前激活源；action=switch_source 切换当前分享源（id 或 url）；action=add_source 添加分享源（url）；action=remove_source 移除分享源（id，至少保留 1 个）；action=reset_sources 恢复默认分享源；action=list 列出当前分享源的工坊工程广场（page、perPage≤50、sort=newest\|heat、q 关键词，返回 projects 与 total）；action=detail 查看分享码对应的工程详情（code，读取并解析工程但不导入本地）；action=download 下载并导入分享码对应的工程到本地工程列表（code，不自动切换活动工程，返回导入的工程 id 与名称）。分享源只影响工程广场、分享、下载；游戏数据与 Buff 集、标准词条始终来自默认工坊。

| 参数      | 必填 | 类型                                                                                               | 说明                                          |
| --------- | ---- | -------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `action`  | 否   | string（sources、switch_source、add_source、remove_source、reset_sources、list、detail、download） | 操作类型（默认 list）                         |
| `id`      | 否   | string                                                                                             | 分享源实例 id（switch_source、remove_source） |
| `url`     | 否   | string                                                                                             | 分享源地址（switch_source 或 add_source）     |
| `code`    | 否   | string                                                                                             | 分享码（detail、download）                    |
| `page`    | 否   | number                                                                                             | 页码（默认 1）                                |
| `perPage` | 否   | number                                                                                             | 每页条数（1-50，默认 12）                     |
| `sort`    | 否   | string（newest、heat）                                                                             | 排序（默认 newest）                           |
| `q`       | 否   | string                                                                                             | 关键词（标题、作者）                          |

### `workshop_game`

读取默认工坊的游戏数据接口。action=version 获取游戏数据版本（当前版本 latest 与可用版本 available）；action=list 列出某类图鉴实体（entity：character、weapon、echo、echo-set，可带 query 按名称过滤；返回名称、属性、武器类型、星级、cost、套装等）；action=info 获取单个实体完整信息（entity + name；角色含技能、共鸣链、固有技能与推荐武器，武器含效果与副词条，声骸含技能文案，套装含效果；用于核对实体文案、Buff 条件与机制，避免臆测）；action=images 获取某类实体的图片 URL 映射（entity：character、weapon、echo、echo-set、character-portrait、tags；可用 query 过滤名称）；action=image 获取单个实体的图片 URL（entity + name；variant=portrait 可让角色取立绘，默认图标）。

| 参数      | 必填 | 类型                                         | 说明                                                                  |
| --------- | ---- | -------------------------------------------- | --------------------------------------------------------------------- |
| `action`  | 否   | string（version、list、info、images、image） | 操作类型（默认 version）                                              |
| `entity`  | 否   | string                                       | 实体类型：character、weapon、echo、echo-set、character-portrait、tags |
| `name`    | 否   | string                                       | 实体名称（info、image 必填）                                          |
| `query`   | 否   | string                                       | list、images 时按名称过滤                                             |
| `variant` | 否   | string（icon、portrait）                     | 角色图片变体（默认 icon）                                             |

### `workshop_data`

读取默认工坊的共享数据（Buff 集与标准词条集），与分享源切换无关。action=buff_entities 列出本地已同步的 Buff 集实体（entityType 为 character、weapon、echo、1set、2set、3set、4set、5set，含 entityName、buffCount、source，可用 entityType 或 query 过滤；用于给 buff(action="import") 选择实体）；action=buff_entity 查看某个实体在 Buff 集中的全部 Buff 定义（entityType,entityName；含每个 Buff 的名称、作用域、乘区与规则）；action=buff_search 在 Buff 集中按关键词搜索 Buff、实体；action=substat_sets 读取工坊标准 14 词条集（可选 characterName 查询单个角色；不传则返回已入库的全部角色概要）；action=refresh 立即从默认工坊同步 Buff 集与标准词条集并返回数量。

| 参数            | 必填 | 类型                                                                     | 说明                           |
| --------------- | ---- | ------------------------------------------------------------------------ | ------------------------------ |
| `action`        | 否   | string（buff_entities、buff_entity、buff_search、substat_sets、refresh） | 操作类型（默认 buff_entities） |
| `entityType`    | 否   | string                                                                   | Buff 实体类型                  |
| `entityName`    | 否   | string                                                                   | 实体名称（buff_entity 必填）   |
| `query`         | 否   | string                                                                   | 搜索、过滤关键词               |
| `characterName` | 否   | string                                                                   | substat_sets 时可选的单角色名  |

## 绘制

### `draw`

在聊天区绘制一个安全的交互式 HTML 块（沙箱 iframe，可含内联 CSS 与内联 JS，但不能访问父页面、网络或存储）。用于向用户演示数据、流程图、对比卡片、可点击、可拖动的交互说明、幻灯片式总结等。参数 html 为完整 HTML 片段（自包含，不引用外部资源；样式与脚本内联），title 可选，height 可选（120-720，默认 360）。工具只返回块 id 与确认，不返回 HTML 源码，因此不会污染你的上下文；不要在正文里再输出这段 HTML。每个块内容较多时可拆成多个块或做块内分页。

| 参数     | 必填   | 类型   | 说明                                               |
| -------- | ------ | ------ | -------------------------------------------------- |
| `html`   | **是** | string | 要渲染的完整 HTML 片段（自包含，内联 CSS、JS）     |
| `title`  | 否     | string | 可选：块的标题（显示在块顶部并在无障碍标题中使用） |
| `height` | 否     | number | 可选：块高度（120-720 px，默认 360）               |

## 工程管理、词条集与设置

### `manage_projects`

管理本地工程。action=list 列出全部工程（含是否归档、当前活动、角色）；action=state 查看当前活动工程（或传 id 查看指定工程）的状态：队伍、当前阶段、各阶段锁定；action=create 新建工程并切换为活动工程（name）；action=rename 重命名（id,name）；action=switch 切换活动工程（id，会重载阶段数据；写当前工程操作前先切换到目标工程）；action=clone 克隆工程（id,newName）；action=archive 归档（id，从侧边栏隐藏）；action=unarchive 取消归档（id）；action=delete 永久删除（id）；action=import 从工程 JSON 文本导入（text，可多个工程；返回导入数量与新工程 id、名称）。

| 参数      | 必填 | 类型                                                                                     | 说明                       |
| --------- | ---- | ---------------------------------------------------------------------------------------- | -------------------------- |
| `action`  | 否   | string（list、state、create、rename、switch、clone、archive、unarchive、delete、import） | 操作类型（默认 list）      |
| `id`      | 否   | string                                                                                   | 工程 id                    |
| `name`    | 否   | string                                                                                   | 工程名称（create、rename） |
| `newName` | 否   | string                                                                                   | 克隆的新名称（clone）      |
| `text`    | 否   | string                                                                                   | import 的工程 JSON 文本    |

### `manage_substat`

管理词条集（声骸词条方案）。action=list 列出方案（传 character 列出该角色全部方案：标准 14 词条与自定义；不传则列出各角色概述）；action=get 查看某角色方案完整 5 槽位明细（character,name?；省略 name 或 standard=true 取标准 14 词条）；action=save 新建或覆盖一条**自定义**方案（character,name,slots：5 个槽位，cost 为 1、3/4 且合计 ≤12，每槽副词条 ≤5 不重复；主词条可写字符串或 {type}，副词条可写字符串或 {type,value}）；action=rename 重命名自定义方案（character,name,newName）；action=delete 删除自定义方案（character,name）；action=apply 把方案套用到当前编队中的该角色（character,name?，不传 name 套用标准 14 词条；config 阶段写操作）；action=export 把当前编队中该角色正在使用的 5 个声骸与副词条快照为自定义方案（character,name?,overwrite?）；action=sync_share 拉取工坊标准 14 词条集；action=sync_kuro 从库街区同步绑定账号当前装配的声骸为自定义方案。标准 14 词条由工坊维护，不能改名、删除、覆盖。

| 参数        | 必填 | 类型                                                                            | 说明                     |
| ----------- | ---- | ------------------------------------------------------------------------------- | ------------------------ |
| `action`    | 否   | string（list、get、save、rename、delete、apply、export、sync_share、sync_kuro） | 操作类型（默认 list）    |
| `character` | 否   | string                                                                          | 角色名                   |
| `name`      | 否   | string                                                                          | 方案名                   |
| `newName`   | 否   | string                                                                          | rename 的新方案名        |
| `standard`  | 否   | boolean                                                                         | get 时是否取标准 14 词条 |
| `overwrite` | 否   | boolean                                                                         | export 时同名是否覆盖    |
| `slots`     | 否   | array                                                                           | save 时的 5 个声骸槽位   |

### `manage_settings`

读取或修改应用设置、键位、快捷键、AI 提供商配置与缓存。action=get 读取设置状态（外观主题、交互、性能、库街区登录概要、缓存计数、AI 配置概要等）；action=set 修改设置项（key,value；可用 key 见 get 返回的 modifiableKeys 与描述：theme_mode、theme_accent、theme_background_image、theme_background_source、theme_bg_image_effect、appearance_reset、calc_view、simplify_toolbar、simplify_context_menu、modal_close_position、sidebar_actions、confirm_deletes、toast_position、multi_entry_expand、lock_watermark、lock_watermark_text、kuro_role、gpu_accel、reload_on_result_refresh、reload_on_profile_change、clear_cache(list、info、image、all)/ai_persona_prompt）；action=keymap_get 读取按键图标映射；action=keymap_set 修改单个映射（id,blockKey?,physical?；reset=true 恢复默认）；action=keymap_reset 恢复默认按键映射；action=shortcuts_get 读取界面快捷键；action=shortcuts_set 修改快捷键（id,key）；action=shortcuts_reset 恢复默认快捷键；action=ai_profiles 读取提供商配置列表（apiKey 不返回明文，每个提供商含 headers 与 models）；action=ai_profile_add 新建提供商（label 必填，可选 baseUrl、apiKey、headers 自定义请求头对象、models 模型名数组、contextWindow、maxOutputTokens、maxToolRounds、directRequest）；action=ai_profile_update 修改提供商（id + 可选字段）；action=ai_profile_switch 切换激活提供商（id）；action=ai_profile_delete 删除提供商（id，至少保留 1 个）；action=cache_counts 读取各缓存条目数。

| 参数              | 必填 | 类型                                                                                                                                                                                                        | 说明                                         |
| ----------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `action`          | 否   | string（get、set、keymap_get、keymap_set、keymap_reset、shortcuts_get、shortcuts_set、shortcuts_reset、ai_profiles、ai_profile_add、ai_profile_update、ai_profile_switch、ai_profile_delete、cache_counts） | 操作类型（默认 get）                         |
| `key`             | 否   | string                                                                                                                                                                                                      | set 的设置项 key、shortcuts_set 的快捷键组合 |
| `value`           | 否   | string、number、boolean、object                                                                                                                                                                             | set 的目标值                                 |
| `id`              | 否   | string                                                                                                                                                                                                      | keymap_set 的映射 id、ai_profile_* 的配置 id |
| `blockKey`        | 否   | string                                                                                                                                                                                                      | keymap_set 的图标 key                        |
| `physical`        | 否   | string                                                                                                                                                                                                      | keymap_set 的物理按键（小写字母或空格）      |
| `reset`           | 否   | boolean                                                                                                                                                                                                     | keymap_set 时 true 恢复默认                  |
| `label`           | 否   | string                                                                                                                                                                                                      | AI 配置名称                                  |
| `baseUrl`         | 否   | string                                                                                                                                                                                                      | AI 配置服务地址                              |
| `model`           | 否   | string                                                                                                                                                                                                      | 兼容字段：单个模型名（写入 models）          |
| `models`          | 否   | array                                                                                                                                                                                                       | 提供商可用模型名列表（字符串数组）           |
| `headers`         | 否   | object                                                                                                                                                                                                      | 自定义请求头键值对象（默认 OpenCode 会话头） |
| `apiKey`          | 否   | string                                                                                                                                                                                                      | AI 配置 API Key（空串=清除）                 |
| `contextWindow`   | 否   | number                                                                                                                                                                                                      | 上下文窗口 token 数                          |
| `maxOutputTokens` | 否   | number                                                                                                                                                                                                      | 单次最大输出 token                           |
| `maxToolRounds`   | 否   | number                                                                                                                                                                                                      | 单回合工具轮次上限                           |
| `directRequest`   | 否   | boolean                                                                                                                                                                                                     | 是否浏览器直连                               |

### `skill`

管理技能卡（内置技能只有 grill with docs、draw presentation；其他为自定义技能）。action=list 列出全部技能（名称、类型、描述、启停、是否内置）；action=get 读取一张技能完整内容（name）；action=create 新建自定义技能（name,description?,body,mode? active、passive,enabled?）；action=update 修改技能（name，可改 newName、description、body、mode、enabled；内置技能不可改名）；action=delete 删除自定义技能（name；内置不可删只能禁用）；action=use 激活主动技能并返回正文（name）。**AI 自写 skill 也用本工具创建、维护。**

| 参数          | 必填 | 类型                                             | 说明                                      |
| ------------- | ---- | ------------------------------------------------ | ----------------------------------------- |
| `action`      | 否   | string（list、get、create、update、delete、use） | 操作类型（默认 list）                     |
| `name`        | 否   | string                                           | 技能名（create 的新名称、其它动作定位用） |
| `newName`     | 否   | string                                           | update 时改名（自定义技能）               |
| `description` | 否   | string                                           | 一句话描述（主动技能清单显示）            |
| `body`        | 否   | string                                           | 技能正文（激活后注入的完整规范）          |
| `mode`        | 否   | string（active、passive）                        | active=按需激活、passive=常驻注入         |
| `enabled`     | 否   | boolean                                          | 是否启用                                  |
