# 5090上的安装包与GitHub Release

2026-12-07当前正式19999使用以下三个安装包。它们已复制到本仓库目录下的`release-artifacts/20261207/`，该目录按原有规则不进入Git；git push源码后，可将tgz作为GitHub Release附件上传。

| 文件 | SHA256 |
|---|---|
| `lbk-dsh-satellite-thermal-0.3.0-comsol.2.tgz` | `36acc7f6aebea058c9d0998e8bab9df55f355fde5fc14e8d3f883161101751bd` |
| `satellite-drawings-blanket-plugin-0.5.0-dsh.1.tgz` | `ffd0cac87f874fcdd9617c457c2873a4c71796f27cfa46e83230b5dbc7590f5b` |
| `satellite-drawings-paint-plugin-0.2.0-dsh.1.tgz` | `7b33427f1a4bf2c9a5b2a56aed442018da4b4e2886eadcaf8bbf5f13074749d2` |

绝对目录：`/data/qmh/satellite-plugins-20261029/delivery-20261111/release-artifacts/20261207/`。同目录`SHA256SUMS.txt`可用于校验。对应源码版本也保存在`verification/20261207/release-manifest.json`。

热设计tgz包含运行依赖以便离线安装；COMSOL程序和许可不在包中。前端和配套Python服务必须同时部署。完整部署说明见[本次工作台更新](docs/20261207-workbenches.md)。

矩形加热器保持0.2.2，原源归档仍为`dsh-satellite-heater-drawing-0.2.2-github-source.tar.gz`（Git忽略）。旧喷漆0.1.0、包覆0.3.0包仍留在`dsh-satellite-drawings-sidebar-20261111/plugins/`供历史恢复，不作为本次最新版发布。

本地另提供热设计完整安装套件：`release-artifacts/20261207/thermal-comsol-installation.zip`，含同一插件、配套后端、完整源码及校验。版本随插件为0.3.0-comsol.2。
