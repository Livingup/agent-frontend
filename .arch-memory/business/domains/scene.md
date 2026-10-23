# 场景 scene

## 需求约束
- SCENE-01 关闭窗口、页面卸载、切换工作区、移动端离开 Chat 或普通 detach 仅限释放 scene presence，不得停止运行中的 Agent 任务；切换工作区前必须先释放旧 scene 的 presence。
- SCENE-02 显式停止必须走 stopScene 或 per-Agent interrupt/stop。
- SCENE-03 同一浏览器同源内同一 scene 同时仅限一个标签页持有驱动权；该 claim 不得替代后端独占锁。
