# 工坊数据

工具箱不连接游戏数据上游。游戏数据固定来自默认工坊；Buff 集、标准词条与分享使用可切换的分享源。

## 两个地址

| 项                                                      | 地址                                                                    | 是否可切换 |
| ------------------------------------------------------- | ----------------------------------------------------------------------- | ---------- |
| 游戏数据（角色 / 武器 / 声骸 / 套装 / 图鉴 info）       | 开发 `http://localhost:3000`，线上 `https://wuwa-afyg-share.200503.xyz` | 否         |
| 分享源（工程广场 / 分享 / iframe / Buff 集 / 标准词条） | 默认同上；可在连接配置里增删、切换                                      | 是         |

常量见 [`src/lib/api/consts.ts`](../src/lib/api/consts.ts)；分享源选择见 [`src/lib/data/workshop.svelte.ts`](../src/lib/data/workshop.svelte.ts)。

## 接口

| 用途     | 接口                                                                  |
| -------- | --------------------------------------------------------------------- |
| 列表     | `GET /api/game/list/{entity}`（character / weapon / echo / echo-set） |
| 详情     | `GET /api/game/info/{entity}/{name}`                                  |
| 图片     | `GET /api/game/batch-images`                                          |
| 版本     | `GET /api/game/version/available`                                     |
| Buff 集  | `GET {分享源}/api/buff-sets`                                          |
| 标准词条 | `GET {分享源}/api/substat-sets?character_name=`                       |

完整契约见工坊 [docs/api.md](https://github.com/d4rkOfficial/wuwa-afyg-share/blob/master/docs/api.md)。

## 本地缓存

| 数据                          | 落点                                                          |
| ----------------------------- | ------------------------------------------------------------- |
| 图鉴列表 / info / 图标 / 立绘 | IndexedDB `wuwa-afyg-cache`，键空间 `wuwa-afyg:v4:`           |
| Buff 集                       | IndexedDB `buff-library:v2`，带来源 `base`                    |
| 标准词条                      | IndexedDB `substat-standard-cache`，带来源 `base` / `version` |
| 自定义词条方案                | IndexedDB `substat-plans`                                     |

切换分享源时清掉旧源的 Buff 集与标准词条缓存并重新同步；游戏数据缓存不受影响。工坊不可用时使用上次缓存，不回落直连上游。

设置 → 缓存清理提供「刷新缓存」：清空图鉴列表 / info / 图片缓存并重载页面；连接配置的「立即同步」刷新 Buff 集与标准词条。
