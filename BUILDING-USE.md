# 周边建筑功能

在本目录运行 `npm start`，打开 http://127.0.0.1:4184/ 。第一次在另一台电脑运行时，先按主项目说明安装 Node.js 并运行 `npm ci`。

在地图中确认设计场地和出图范围，打开「自动分析」中的「周边建筑功能」。也可以直接打开 http://127.0.0.1:4184/building.html 查看杭州奥体和金华罗店镇的街区样例。自选场地需要联网读取 OpenStreetMap 数据。直接打开专题页时，可点「在地图上选择设计场地」，搜索附近地标、圈定实际地块并确认。专题可使用当前出图框，或选择场地边界外扩 300 米、600 米，再点「分析我的场地」。城市范围过大时默认选择可用的街区范围。

点击一栋建筑查看用途依据，或使用框选一起修改多栋。片区用途只作为候选，确认后才计入该分类。颜色按类别统一修改。样例范围与实际项目地块独立。

使用项目 JSON 保存及恢复专题修改。PNG 用于排版，SVG 按建筑用途分组，每个建筑轮廓可独立选取。地图数据署名随图导出。

## 卫星自动补绘

在运行工作台的电脑上，通过 Python 安装推理依赖：

~~~sh
python -m pip install numpy opencv-python-headless onnxruntime
~~~

从 [HOT fAIr DINOv3-S Buildings 模型文件页](https://huggingface.co/hotosm/dinov3s-buildings/tree/main) 下载 model.onnx，放到仓库的 .local/roof/model.onnx。服务默认使用 python；使用虚拟环境时，可将 ATLAS_ROOF_PYTHON 设置为该环境的 Python 可执行文件路径再启动服务。地图凭证在本机的「地图配置」填写。

进入「周边建筑功能」后，工作台会对确认的范围自动补绘。可叠加卫星影像核对轮廓，拖动建筑调整位置，使用 Delete 或 Backspace 删除，Ctrl+Z 撤销。未能判定用途的建筑显示为灰色。选择建筑后可手动指定用途，包括「交通」。