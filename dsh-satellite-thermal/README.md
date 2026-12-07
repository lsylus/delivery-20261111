# 卫星热设计工作台 0.3.0-comsol.2

工作台沿用喷涂、包覆的浅色卡片、简洁工具栏和分步流程，保留历史工程、会话绑定、三维选区、热拓扑、参数核查与运行记录。新版默认调用 5090 本机 COMSOL 6.4，输出真实温度云图、温度统计和可下载的 `.mph` 工程。

## 部署组成

| 部分 | 职责 | 运行环境 |
|---|---|---|
| `plugin` | DSH 工作台、原生会话上下文与 MCP 工具 | 现有 DSH Web / Node 22+ |
| `service` | 持久工程、资料提取、STEP 预览、外热流与异步队列 | 5090 / Python 3.12 + CadQuery |
| COMSOL 执行器 | 冻结输入、原生建模、稳态求解与结果回读 | 5090 已安装且具备相应许可的 COMSOL 6.4 |

COMSOL 执行器由 service 启动独立进程，不增加 worker HTTP 端口。网页关闭不停止已提交计算。服务重启后按原任务身份继续查询；求解器进程或服务器本身中断时，不承诺从有限元迭代中间点续算。

**插件包和 service 必须同步更新。** 只安装前端 tgz 不会把旧 service 的 NX 求解器改成 COMSOL。完整部署方式、支持边界与实测记录见 [5090 COMSOL 部署说明](docs/COMSOL-5090.md)。当前已新增到正式19999；COMSOL服务监听127.0.0.1:18776，已有8790服务未替换。部署记录见仓库根目录的docs/20261207-workbenches.md。

## 启动服务

在 5090 使用具备 `service/requirements.txt` 依赖的 Python 环境：

```sh
export THERMAL_DATA_DIR=/absolute/persistent/thermal-data
export THERMAL_SOLVER=comsol
export THERMAL_COMSOL_BIN=/usr/local/bin/comsol
/path/to/venv/bin/python scripts/start-comsol-service.py --port 8790
```

已有历史数据时，停旧 service 后使用**相同持久目录**，并先备份完整目录。只运行一个业务服务进程，不使用 `--reload`、多个 Uvicorn worker 或共享此目录的多副本。DSH 插件设置中的服务根地址保持为该服务地址（通常 `http://127.0.0.1:8790`），访问令牌仅保存在 DSH 服务端。

在现有 DSH 的 **插件 → 添加插件** 中使用 `lbk-dsh-satellite-thermal-0.3.0-comsol.2.tgz` 的服务器绝对路径。通过插件管理器替换旧包，避免遗留旧版公共 Skill 文件。本包继续不注册公共 Skill，保留 MCP 和会话上下文功能。

## 使用顺序

1. 新建工程，或从“历史工程”选择已有工程，导入 STEP 或几何交付 ZIP。
2. 导入热参数资料，检查材料、功耗、热关系、边界和估值来源。
3. 保存参数后，在“运行与结果”主动新增计算。保存只创建输入修订，不自动启动求解。
4. 查看冻结输入、原生回读、温度云图与数值热收支；下载 `.mph` 和结果文件。

历史 NX 工程和结果仍可查看。旧的 NX 活动任务不会被新版重新解释为 COMSOL 任务；如需继续旧任务，须使用原 NX 执行配置。`THERMAL_SOLVER=nx` 保留显式兼容路径。

## 支持范围与验证

当前支持稳态实体传热、域材料与功耗、定温、面热流、接触热阻、组件热导、原生表面对表面辐射与六向入射热流。二维壳、瞬态和显式辐射连接倍率尚未映射，提交时明确拒绝。复杂几何若不能唯一映射实际表面，也会明确失败。

已用真实 COMSOL 完成解析导热、接触热阻、热导、光谱六向热流及三部件 HTTP 求解验证；验证资料与限制见部署说明。尚未用用户真实整星工程完成工程验收。

## 开发

```sh
mkdir -p dist
cd web
npm ci
npm test
npm run build
cd ../plugin
npm ci
npm test
npm run build
npm pack --pack-destination ../dist
```

service 运行与回归见 [service/README.md](service/README.md)。已有 `nx-worker`、NX 数据合同与旧验证文档保留供历史兼容参考，不作为 COMSOL 的验收证据。COMSOL 合同补充见 [docs/COMSOL-5090.md](docs/COMSOL-5090.md)。

用户模型、令牌、运行数据、COMSOL 程序与许可不随安装包发布。`vendor/nx-ug-thermal` 保留原源码和 LICENSE；外热流算法来源见 `vendor/SOURCES.md`。热拓扑使用 React Flow，三维使用 Three.js。

## 离线发布包重建

完成前端和插件构建后，`npm pack`会按`bundledDependencies`打包运行依赖。需要提前执行插件的`npm ci`；打包不包含COMSOL程序。

```sh
python scripts/package-comsol-release.py \
  --plugin dist/lbk-dsh-satellite-thermal-0.3.0-comsol.2.tgz \
  --output dist/thermal-ui-comsol-0.3.0-comsol.2
```

该命令在当前子项目范围收集Git源码，校验tgz版本和离线运行依赖，生成源码、后端、插件和SHA256交付包。`scripts/build-release.ps1`、旧NX安装套件脚本及旧文档保留作历史参考；COMSOL发布使用此流程。
