# 卫星工程插件交付源码

本目录对应 GitHub 仓库 `lsylus/delivery-20261111`。2026-12-07 已同步当前喷漆、包覆和 COMSOL 热设计源码，并保留矩形加热器 0.2.2 的原交付源码。

| 目录 | 插件版本 | 用途 |
|---|---|---|
| `dsh-satellite-drawings-paint-blanket/` | 喷漆 `0.2.0-dsh.1`、包覆 `0.5.0-dsh.1` | 简洁工作台、历史工程、同模型多部件方案、DSH安装面和局部露出规划 |
| `dsh-satellite-thermal/` | `0.3.0-comsol.2` | 热拓扑、参数核查、历史工程、5090本机COMSOL稳态求解与温度云图 |
| `dsh-satellite-heater-drawing-0.2.2/` | `0.2.2` | Excel驱动矩形加热器DWG/PDF出图，保持原交付 |

每个项目保留独立的依赖、构建入口和测试。喷漆、包覆共用出图后端；热设计使用独立 Python service 与本机 COMSOL。三个插件的配套后端都要随前端一起更新，不能只替换网页文件。

## 19999 部署

喷漆、包覆已替换19999原版本，热设计已新增。旧工程数据保留；正式浏览器已验证喷漆模型、图纸和历史可读取，包覆电机及工程历史可读取，热设计显示COMSOL已就绪。使用方式与验收范围见 [本次更新与部署说明](docs/20261207-workbenches.md)。

热设计支持稳态三维实体，目前不支持二维壳、瞬态与显式辐射连接倍率。COMSOL程序及许可、CAD转换器、账号配置、令牌、数据库和实际用户模型不属于源码仓库。

## 安装包与 GitHub

Git只提交源码、测试、说明和校验清单。5090本目录的 `release-artifacts/20261207/` 保存三个已安装的tgz，按原仓库规则忽略，不随git push上传；需要分发二进制时附到GitHub Release。文件名、位置与SHA256见 [RELEASE_ASSETS.md](RELEASE_ASSETS.md)。

此根目录就是Git仓库，不要在子项目重复执行git init。推送的是当前main分支的提交：

```sh
cd /data/qmh/satellite-plugins-20261029/delivery-20261111
git status --short --branch
git push origin main
```

保留的演示/合成CAD夹具供回归使用。670 MB原始整星装配和catch装配仍是外部验收输入。运行中的服务使用独立发布目录；同步本源码仓库不重启或改动正式服务。
