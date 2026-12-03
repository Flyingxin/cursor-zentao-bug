# 存疑规范

命中任一条：写入修复跟进日志（`pending_confirm`）+ **跳过改代码**；全栈且路径齐全的联动修改除外（仍建议记 note/`cross_layer` 说明联动点）。

| category | 何时使用 |
|----------|----------|
| `requirement_doubt` | 需求不合理 / 缺验收标准 / 与现网冲突 |
| `cross_layer` | 需前端+后端联动；非全栈或全栈缺路径时跳过（后端侧含库时写在后端项下） |
| `role_mismatch` | 超出当前角色 |
| `approach_change` | 多种改法需选择，或要换方案 |
| `backend_api_missing` | 后端接口缺失 |
| `backend_logic` | 后端接口有但逻辑/返回不足 |
| `frontend_field_missing` | 前端缺字段 |
| `frontend_field_wrong` | 前端字段名/类型/传参错误 |
| `database_change` | 需改表结构、索引、历史/初始化数据（归属后端侧；两层定位时写入后端） |
| `repro_unclear` | 无法复现、环境不一致 |
| `info_insufficient` | 缺截图、契约、库表、项目路径等 |
| `other` | 其它需用户拍板的不确定项 |

**铁律**：阻塞性存疑 → `pending_confirm` → 跳过修改 → 等确认。`detail` 写清现象、分层判断、各端改动点（若联动）、建议顺序、待确认问题。

对外回复结构：结论 → 需求合理性判断 → 操作步骤 → 定位分析 → 联动（可选）→ 待确认；能用无序/有序列表尽量用列表。

定位写法与接口分流见 `05-layer-positioning.md`；角色无法改对应层时用 `role_mismatch` 等落盘。
