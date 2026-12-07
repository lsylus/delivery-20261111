# 输入数据

## 1. DSH 插件输入边界

插件接收用户在页面、对话和 MCP 工具中的操作，通过配置的热服务 URL 转发 HTTP 请求。
插件不保存完整项目，也不应接收或暴露服务令牌以外的 Worker 凭据。

主要入口：

| 操作 | 服务接口 | 数据 |
|---|---|---|
| 新建/读取项目 | `POST/GET /api/projects` | 项目名称或项目公共状态 |
| 更新热参数 | `PATCH /api/projects/{pid}` | 当前 `revision` 和待更新字段 |
| 导入几何 | `POST /api/projects/{pid}/geometry` | STEP/STP 或几何 ZIP |
| 导入资料 | `POST /documents`、`POST /text` | 文件或文本及来源角色 |
| 读取标准输入 | `GET /standard` | 标准化项目快照 |
| 计算外热流 | `POST /heatflux` | 当前 revision、轨道和工况输入 |
| 创建运行 | `POST /runs` | 当前 revision 和可选 `caseId` |

所有写操作应读取最新项目后使用返回的 `revision`。不要猜测 revision。

## 2. 几何输入

### 2.1 单 STEP

支持 `.step`、`.stp`。服务将输入规范化为项目目录中的 `geometry.step`，计算 SHA-256，
并用 CadQuery/OCCT 读取实体、自由曲面、面、局部包围盒和预览网格。

### 2.2 上游几何 ZIP

几何 ZIP 必须只有一个 `simplified.step`，可以同时包含 `properties.json`。ZIP 中的路径穿越、
符号链接、重复文件和超限展开会被拒绝。

`properties.json` 只用于身份和属性交接。组件映射顺序为：

1. 明确且唯一的 `stepIndex`；
2. 唯一匹配的 `boundsMm`，并可用 `simplifiedVolumeMm3` 或 `volumeMm3` 复核；
3. 不能唯一匹配时保持未映射，禁止按数组顺序猜测。

### 2.3 包络体和布局

当前热服务没有独立的 envelope 或 layout 对象：

- 包络信息位于上游属性中的 `boundsMm`、体积等字段，只用于组件映射和展示。
- 组件空间布局已经写入 STEP 坐标；热服务从实际形体派生 `center`、`size`、`boundsMm`。
- 热服务不执行自动布局优化，也不接受一个独立位姿数组覆盖 STEP。

因此，若上游改变布局或包络，必须导出新的 STEP/ZIP，并作为新的几何输入导入。

## 3. 组件格式

项目中的 `components[]` 每项表示 STEP 中一个实体或自由曲面：

| 字段 | 类型/单位 | 说明 |
|---|---|---|
| `id` | string | 稳定组件 ID；热关系、边界和结果的关联键 |
| `sourceId` | string，可选 | 上游几何组件 ID |
| `name` | string | 展示名称，不作为关联键 |
| `stepIndex` | integer，1 开始 | STEP 体/曲面序号，必须覆盖所有组件 |
| `kind` | `solid` / `shell` | 三维实体或二维曲面 |
| `center` | number[3]，mm | 实际几何中心 |
| `size` | number[3]，mm | X/Y/Z 包围尺寸 |
| `boundsMm` | number[6]，mm | `[xmin,ymin,zmin,xmax,ymax,zmax]` |
| `volumeMm3` | number，mm3 | 壳为 0；不能据此推断质量 |
| `surfaceAreaMm2` | number，mm2 | 实际形体表面积 |
| `material` | string | 材料标识 |
| `conductivity` | number，W/(m*K) | 导热率 |
| `density` | number，kg/m3 | 密度 |
| `specificHeat` | number，J/(kg*K) | 比热容 |
| `power` | number，W | 内热耗散 |
| `emissivity` | number，0..1 | 红外发射率 |
| `absorptivity` | number，0..1 | 太阳吸收率 |
| `thickness` | number，mm | `shell` 必填且大于 0 |
| `temperatureLimitMin/Max` | number，K，可选 | 工作温限；未知时不估算验收范围 |
| `faces` | array | 真实表面列表 |
| `provenance` | object | provided/estimated/derived/manual 来源和原因 |

无效或缺失的数值可被标准化为显式估值，并在 `issues[]` 中留下警告。组件 ID、表面 ID、
拓扑端点不能估算。

## 4. 表面格式

`components[].faces[]`：

| 字段 | 类型/单位 | 说明 |
|---|---|---|
| `id` | string | 稳定 faceId，格式由服务生成 |
| `index` | integer，1 开始 | 当前组件内的 STEP 面序号 |
| `name` | string | 展示名称 |
| `normal` | number[3] | 源 STEP 坐标中的法向 |
| `center` | number[3]，mm | 面中心 |
| `areaMm2` | number，mm2 | 面积 |
| `boundsMm` | number[6]，mm | 面包围盒 |
| `geometryType` | string | OCCT 几何类型，例如 `PLANE` |
| `emissivity/absorptivity` | number，0..1，可选 | 面级覆盖；缺失时继承组件 |
| `side`、`availableSides` | string/array，可选 | 壳面的正反侧语义 |

GLB 预览节点携带 `componentId`、`faceId`、`stepIndex` 和 `faceIndex`。该预览来源是
`source-step-tessellation`，不是 NX 网格。

## 5. 热拓扑

`links[]` 每项连接两个不同对象：

| 字段 | 说明 |
|---|---|
| `id` | 唯一关系 ID |
| `source` / `target` | 两端 componentId |
| `sourceFace` / `targetFace` | 可选 faceId |
| `kind` | `contact`、`conductance` 或 `radiation` |
| `value` | 关系数值 |
| `unit` | contact=`m2*K/W`，conductance=`W/K`，radiation=`1` |
| `provenance` | 来源、状态和估值原因 |

`radiation.value` 是配置的交换倍率，不是 NX 计算得到的视因数；真实视因数由 NX 处理。
不能凭包围盒重叠自动创造热连接。

## 6. 边界条件

`boundaries[]`：

| 字段 | 说明 |
|---|---|
| `id` | 唯一边界 ID |
| `name` | 展示名称 |
| `kind` | `space`、`heatflux` 或 `temperature` |
| `targets` | 至少一个 `{componentId, faceId?}` |
| `value` | 数值 |
| `unit` | heatflux=`W/m2`，其他=`K` |
| `provenance` | 来源和估值说明 |

目标必须引用真实存在的组件和表面。

## 7. 工况、轨道和设置

`cases[]` 表示稳态工况。每项包含 `id`、`name`、`kind`、`time`、`season`、`source`，以及
六向热流 `flux.{+X,-X,+Y,-Y,+Z,-Z}`，单位 `W/m2`。六向值必须来自同一时刻。

`valueKind` 当前为 `incident-total` 等明确含义；`opticalCoefficientsApplied` 表示热流是否已乘
光学系数，避免重复计算。

`orbit` 包含半长轴、偏心率、倾角、升交点赤经、近地点幅角、真近点角和季节。
`settings` 包含：

- `autoRun=false`：保存不自动求解；
- `meshSizeMm`：NX 网格目标尺寸；
- `spaceTemperatureK`：空间温度；
- `initialTemperatureK`：初始温度。

## 8. 统一单位

| 物理量 | 单位 |
|---|---|
| 几何长度/壳厚/网格尺寸 | mm |
| 面积 | mm2 |
| 体积 | mm3 |
| 温度 | K |
| 功耗 | W |
| 热流 | W/m2 |
| 导热率 | W/(m*K) |
| 密度 | kg/m3 |
| 比热容 | J/(kg*K) |
| 接触热阻 | m2*K/W |
| 集总热导 | W/K |

网页可显示摄氏度，但服务、快照和 NX 结果中的物理温度使用 K。
