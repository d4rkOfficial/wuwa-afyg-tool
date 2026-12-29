# 知识层

`src/knowledge` 保存《鸣潮》的静态知识，供计算配置、编译器、界面与文档生成脚本共用。

## 目录

| 目录                     | 内容                                                     |
| ------------------------ | -------------------------------------------------------- |
| `src/knowledge/core/`    | 作用表、引用来源、面板配置、乘子、公式、版本链、公式档位 |
| `src/knowledge/data/`    | 游戏术语、数值表、效应、偏谐系数、副词条档位、数据类型   |
| `src/knowledge/display/` | 展示标签、分组、单位、乘子展示形态、纯格式化函数         |
| `src/knowledge/rules/`   | 词条落点、响应映射、条件档位、公式与条目规则             |

`src/knowledge/core` 是 `@d4rkofficial/coconut-config` 的源包，只引用自身相对模块与 `$coconut-core`。

## 依赖方向

```text
coconut-core <- knowledge/core <- knowledge/{data,display,rules}
knowledge  <- lib/calc <- UI
```

- `src/coconut-core` 不引用 `knowledge`。
- `src/knowledge` 不引用 `$lib`、`$app`、Svelte 组件、store、网络请求或 Node 内置模块。
- `src/lib/calc/core-config.ts` 把 `knowledge/core` 的配置装成内核注册表。
- 界面直接引用 `$knowledge` 下的纯数据与规则；运行期状态留在 `src/lib`。

## 公式档位

`src/knowledge/core/profiles.ts` 定义 `panel` 与 `coefficient` 两个档位。内核只读取 `FormulaDef.profile`、`BuffActionDef.initByProfile`、`BuffEffect.onlyProfile`，不识别具体游戏语义。

## 新增游戏知识

| 场景           | 修改位置                                                                                        |
| -------------- | ----------------------------------------------------------------------------------------------- |
| 新作用         | `knowledge/core/actions.ts`、`refs.ts`、`knowledge/display/index.ts`                            |
| 新乘子或公式   | `knowledge/core/multipliers.ts`、`formulas.ts`、`versions.ts`                                   |
| 新公式档位     | `knowledge/core/profiles.ts`，在 `actions` 的 `initByProfile` 与 `formulas` 的 `profile` 中使用 |
| 新数值表或效应 | `knowledge/data/`                                                                               |
| 新规则映射     | `knowledge/rules/`                                                                              |
| 新展示元数据   | `knowledge/display/index.ts`                                                                    |

## 校验

| 命令                               | 范围                                   |
| ---------------------------------- | -------------------------------------- |
| `node scripts/check-calc-core.mjs` | 内核纯度、零语料、零内置表、子路径出口 |
| `node scripts/check-knowledge.mjs` | 知识层不带 UI、store、路由、网络依赖   |
| `pnpm run check`                   | 静态检查与上述门禁                     |
