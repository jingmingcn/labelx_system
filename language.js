export const locale=localStorage.getItem('voxel.language')==='zh-CN'?'zh-CN':'en-US'
const chinese=locale==='zh-CN'
document.documentElement.lang=locale
const targetLanguage=chinese?'English':'简体中文'
export const languageSwitch=`<button type="button" id="language" translate="no" lang="${chinese?'en':'zh-CN'}" aria-label="${targetLanguage}" title="${targetLanguage}">${chinese?'En':'中'}</button>`
document.addEventListener('click',event=>{
  if(!event.target.closest('#language'))return
  localStorage.setItem('voxel.language',chinese?'en-US':'zh-CN')
  location.reload()
})

if(chinese)document.title='Voxel · 影像标注工作区'
const messages=new Map(`Region|区域
 and its labels will be removed.| 及其标注将被删除。
Original image|原始影像
Select between 1 and 10,000 slices from one series.|请选择同一序列的 1 至 10000 张切片。
Each slice must be at most 80 MiB.|每张切片最大 80 MiB。
Maximum 32 megapixels per slice.|每张切片最大 3200 万像素。
Unable to load the shared workspace. Reload to retry.|无法加载共享工作区，请刷新重试。
Unable to reach the account service. Reload to retry.|无法连接账户服务，请刷新重试。
Unable to open settings. Check your admin access.|无法打开设置，请检查管理员权限。
Local provider service unavailable.|本地 AI 服务不可用。
Request failed. Check that the local server is running.|请求失败，请检查本地服务器是否运行。
Task not found or no longer assigned to you.|任务不存在或已分配给其他用户。
Request too large.|请求过大，请减少标注数量或文件大小。
Copy this browser’s previous projects, tasks, original images and annotations to the server. Tasks without a matching active account will be assigned to you. Existing browser data will remain here as a backup.|将此浏览器中原有的项目、任务、原始影像和标注复制到服务器。无法匹配有效账户的任务将分配给您。浏览器中的原始数据会保留为备份。
Medical image labeling|医学影像标注
Sign in|登录
Sign in to your imaging workspace.|登录影像标注工作区。
Create admin account|创建管理员账户
Set up your local workspace. This account will manage users and AI providers.|初始化本地工作区。此账户可管理用户和 AI 服务商。
Workspace setup pending|工作区尚未初始化
The administrator needs to create the first account on the host Mac. Reload this page once setup is complete.|请管理员在主机上创建首个账户，然后刷新页面。
Check again|重新检查
Display name|显示名称
Full name|姓名
Username|用户名
Password|密码
At least 12 characters|至少 12 个字符
Confirm password|确认密码
Repeat password|再次输入密码
Passwords do not match.|两次输入的密码不一致。
Incorrect username or password, or account disabled.|用户名或密码错误，或账户已停用。
Too many attempts. Try again in a minute.|尝试次数过多，请一分钟后重试。
Username is already taken.|用户名已被使用。
Use 3–48 letters, numbers, dots, underscores or hyphens. Start with a letter or number.|请输入 3 至 48 个字符，以字母或数字开头，可包含点、下划线和连字符。
Patients|患者
Tasks|任务
Projects|项目
Team|团队
Patient list|患者列表
Select a patient to review studies and label image series.|选择患者，查看检查并标注影像序列。
Patient, exam, diagnosis or series|患者、检查、诊断或序列
New exam|新建检查
Changing the patient or project moves this series to a new exam without the previous diagnosis or date. The old exam is removed if empty.|更改患者或项目会将此序列移至新检查，原诊断和日期不会转移。若原检查不再含有序列，则该检查将被移除。
Edit exam|编辑检查
Exam reference|检查标识
Exam date|检查日期
Diagnosis (optional)|诊断（可选）
Diagnosis|诊断
No diagnosis recorded|暂无诊断
3D volume|三维重建
Enter an exam reference.|请输入检查标识。
Diagnosis must be at most 500 characters.|诊断不能超过 500 个字符。
Invalid exam date.|检查日期无效。
Select an available exam for this patient.|请选择此患者的有效检查。
Different DICOM study. Create a new exam for this series.|DICOM 检查不一致，请为此序列新建检查。
This DICOM study already has an exam. Use Add series on that exam.|此 DICOM 检查已存在，请在相应检查下添加序列。
Only the creator or an admin can edit this exam.|仅创建者或管理员可编辑此检查。
Exam changed elsewhere. Reload before editing.|检查已更新，请重新加载后再编辑。
No matching patients. Import a series or check your assignments.|未找到匹配的患者。请导入序列或查看任务分配。
All patients|全部患者
Import series|导入序列
Import DICOM folder|导入 DICOM 文件夹
DICOM folder|DICOM 文件夹
Select a de-identified folder. Voxel reads subfolders locally and uploads the selected series with original metadata and pixels.|请选择已脱敏的文件夹。Voxel 会在本地读取子文件夹，并上传所选序列的原始元数据和像素。
Import selected|导入所选序列
Exams|检查
Series|序列
Skipped files|已跳过文件
Checking folder|正在检查文件夹
Image position|图像位置
Instance number|实例编号
Frame order|帧顺序
Numeric filename|文件名数字顺序
Single image|单张影像
Importing series|正在导入序列
Imported|已导入
Failed|失败
Done|完成
Series already imported|序列已导入
Missing or invalid patient ID, study UID or series UID|患者编码、检查 UID 或序列 UID 缺失或无效
Not a DICOM image|非 DICOM 影像
Unsupported modality|不支持此影像类型
Series exceeds 10,000 frames|序列超过 10,000 帧
Study UID|检查 UID
Series UID|序列 UID
Add series|添加序列
Edit series|编辑序列
Upload series|上传序列
Coded patient ID|患者编码
Study reference|检查标识
Series / task name|序列或任务名称
e.g. P-001|例如 P-001
e.g. Baseline|例如 基线检查
Series files · select one or more slices|序列文件 · 选择一张或多张切片
Choose one series of single-frame or multi-frame monochrome DICOM (native, JPEG, JPEG-LS, JPEG 2000 or RLE), or numbered PNG/JPEG images. Use de-identified files only. Original metadata is stored. Limit 512 MiB per multi-frame file or 80 MiB per single image.|选择同一序列的单帧或多帧灰度 DICOM 文件（原始、JPEG、JPEG-LS、JPEG 2000 或 RLE）或已编号的 PNG/JPEG 图像。系统会保存原始元数据，请仅使用已脱敏的文件。多帧文件最大 512 MiB，单张影像最大 80 MiB。
Enter a patient ID, study and series name.|请输入患者编码、检查标识和序列名称。
Task dashboard|任务看板
Manage and track your medical image labeling tasks.|管理并跟踪医学影像标注任务。
Organize labeling tasks by project.|按项目管理标注任务。
View users, roles and assigned tasks.|查看用户、角色和已分配任务。
New task|新建任务
New project|新建项目
Create user|创建用户
tasks|个任务
All tasks|全部任务
My tasks|我的任务
To do|待处理
In progress|进行中
In review|审核中
Completed|已完成
High|高
Medium|中
Low|低
Task name|任务名称
Modality|影像类型
Project|项目
Status|状态
Priority|优先级
Assignee|负责人
Due date|截止日期
Search tasks...|搜索任务…
Filters|筛选
Filter tasks|筛选任务
Apply filters|应用筛选
Reset|重置
All|全部
Clear filters|清除筛选
No matching tasks.|未找到匹配的任务。
Name|名称
Add|添加
Delete task?|删除任务？
Delete|删除
Cancel|取消
Save changes|保存更改
Tasks in review|待审核任务
No tasks in review.|暂无待审核任务。
Manage|管理
Role|角色
Labeler|标注员
Admin|管理员
Access|账户状态
Active|启用
Disabled|停用
Reset password|重置密码
Leave blank to keep current password|留空以保留当前密码
Saving will sign this user out.|保存后该用户将退出登录。
Admins can manage accounts and AI provider settings.|管理员可管理账户和 AI 服务商设置。
Change password|修改密码
Current password|当前密码
New password|新密码
Update password|更新密码
Sign out|退出登录
LLM settings|大模型设置
Admin · Changes apply to all local labelers|管理员 · 更改对所有标注员生效
Provider|服务商
OpenAI-compatible|兼容 OpenAI
Base URL|基础 URL
Enter a trusted API root. Voxel appends /chat/completions. Use HTTPS or HTTP on localhost.|输入可信的 API 根地址。系统会追加 /chat/completions。请使用 HTTPS，本机也可使用 HTTP。
Vision model|视觉模型
Model ID|模型 ID
API key|API 密钥
Saved · Leave blank to keep|已保存 · 留空以保留密钥
Enter provider API key|输入服务商 API 密钥
The local server saves the key in a private file. Each approved request sends the prompt and rendered image to this provider.|服务器将密钥保存在私有文件中。每次授权请求都会向该服务商发送提示词和渲染后的图像。
Save settings|保存设置
Loading image…|正在加载影像…
Box|矩形
Ellipse|椭圆
Polygon|多边形
Contour|自由轮廓
Brush|画笔
Eraser|橡皮擦
Point|标记点
Ruler|测距
Angle|测角
Pan|平移
Window / level|窗宽窗位
Window preset|预设窗
Auto|自动
Soft tissue|软组织窗
Lung|肺窗
Bone|骨窗
Brain|脑窗
Invert|反色
Reset view|重置视图
Play|播放
Pause|暂停
Slice|切片
Label|标注
Brush size|画笔大小
Undo|撤销
Redo|重做
Copy previous|复制上一层
Finish polygon|完成多边形
Reviewed|已查看
Next unreviewed|下一张未查看
reviewed|已查看
annotations|个标注
AI labeling|AI 标注
What should AI label?|希望 AI 标注什么？
Send only this de-identified slice and prompt to the selected AI provider. Fees may apply.|同意仅向所选 AI 服务商发送当前脱敏切片和提示词。可能产生费用。
Generate suggestions|生成建议
AI labeling is off. An admin can set up a provider in Settings.|AI 标注未启用。请管理员在设置中配置服务商。
Accept|接受
Reject|拒绝
Review each box. Saving discards pending suggestions.|请逐一审核标注框。保存时会丢弃未处理的建议。
No pending suggestions.|暂无待处理建议。
Enter a labeling target.|请输入标注目标。
Confirm permission before sending.|请先确认发送授权。
Cancel request|取消请求
Waiting for provider…|正在等待服务商响应…
No regions suggested. Try a more specific target.|未找到建议区域。请更具体地描述目标。
Request canceled.|请求已取消。
Export JSON|导出 JSON
Mask PNG|导出 PNG 掩膜
Research use only. Verify all measurements and AI suggestions.|仅供研究使用。请核实所有测量结果和 AI 建议。
Finish or cancel the current drawing first.|请先完成或取消当前绘制。
Click three points. The middle point is the vertex.|依次点击三个点，第二个点为顶点。
Click vertices. Enter finishes, Esc cancels.|依次点击顶点，按回车完成，按 Esc 取消。
Drag horizontally for width and vertically for level.|水平拖动调整窗宽，垂直拖动调整窗位。
Wheel or arrow keys change slices. Ctrl + wheel zooms.|滚轮或方向键切换切片，Ctrl + 滚轮缩放。
Discard unsaved changes?|放弃未保存的更改？
Choose one patient, study and series with matching dimensions and modality.|请选择同一患者、检查和序列的图像，确保尺寸和影像类型一致。
This selection contains duplicate DICOM instances.|所选文件包含重复的 DICOM 实例。
Mixed or incomplete slice geometry. Separate localizers and different acquisition planes.|切片空间信息不一致或不完整。请分别导入定位像和不同扫描平面。
Invalid DICOM orientation.|DICOM 方向无效。
Repeated slice positions. Import each temporal phase or echo separately.|切片位置重复。请分别导入各个时相或回波。
Cannot order DICOM slices without position or distinct instance numbers.|无法排序。请确保有切片位置或唯一的实例编号。
Import / export masks|导入 / 导出掩膜
Back to MPR|返回多平面重建
Import a 3D mask|导入三维掩膜
Choose DICOM SEG, .nii or .nii.gz|选择 DICOM SEG、.nii 或 .nii.gz 文件
Download|下载
Verify the patient and series before replacing. This replaces all 3D labels and clears stroke history. Existing 2D marks stay unchanged. Save changes in MPR to commit.|替换前请核对患者和序列。将替换所有三维标签并清空笔画历史，保留现有二维标注。请在多平面重建中保存更改。
Replace 3D labels|替换三维标签
Export current 3D labels|导出当前三维标签
Exports include unsaved edits. DICOM SEG includes source UIDs and segment names. Use de-identified data only.|导出包含未保存的修改。DICOM SEG 包含源影像 UID 和分割名称。请仅使用已脱敏的数据。
Processing mask…|正在处理掩膜…
Aligned to source grid|与原始影像网格对齐
voxels|个体素
Invalid mask file.|掩膜文件无效。
This mask is too fragmented to save.|掩膜过于分散，无法保存。
Mask file exceeds the size limit.|掩膜文件超出大小限制。
Use a 3D NIfTI-1 label map with a valid sform or qform.|请使用带有有效 sform 或 qform 的三维 NIfTI-1 标签图。
Mask geometry does not match this series.|掩膜空间信息与当前序列不匹配。
Mask exchange requires original DICOM positions, orientation and pixel spacing.|导入和导出掩膜需要原始 DICOM 位置、方向和像素间距。
A mask can contain up to eight non-overlapping labels.|掩膜最多支持八个互不重叠的标签。
DICOM SEG requires matching study, series, frame of reference and source image identifiers.|DICOM SEG 需要匹配的检查、序列、参考坐标系和源影像标识。
Use an uncompressed binary DICOM SEG.|请使用未压缩的二值 DICOM SEG。
Use labels without backslashes or control characters.|标签中不能包含反斜杠或控制字符。
Segment names must contain 1 to 48 characters.|分割名称长度须为 1 至 48 个字符。
MPR · 3D segmentation|多平面重建 · 三维分割
Axial|轴位
Coronal|冠状位
Sagittal|矢状位
Stack XY|序列 XY
Stack XZ|序列 XZ
Stack YZ|序列 YZ
3D labels|三维标签
Drag to rotate|拖动旋转
Paint a segment to see it here.|绘制分割区域后在此预览。
Navigate|定位
3D brush|三维画笔
Active segment|当前分割标签
Add label|添加标签
Apply|应用
Rename|重命名
Brush radius|画笔半径
Overlay opacity|叠加不透明度
Center|居中
Window width|窗宽
Window level|窗位
Outside scan|超出影像范围
units|单位
Saved|已保存
Unsaved changes|尚未保存
Patient orientation · LPS|患者坐标系 · 左后上（LPS）
Stack coordinates only. Anatomical orientation is unavailable.|仅显示序列坐标，无法确定解剖方向。
Scroll to step through a plane. Drag to move the crosshair or paint. Painting replaces other labels. Erasing affects the active label only.|滚轮逐层浏览，拖动定位或绘制。画笔会覆盖其他标签，橡皮擦只擦除当前标签。
MPR supports up to 134,217,728 voxels. Import a smaller spatial stack.|多平面重建支持约 1.34 亿个体素，请导入更小的空间序列。
Invalid segment labels.|分割标签无效。
Invalid segmentation slice.|分割切片无效。
Invalid segmentation run.|分割范围无效。
3D reconstruction|三维重建
Back to slices|返回切片
Projection|投影方式
Volume rendering|体绘制
Maximum intensity|最大密度投影
Threshold|阈值
Opacity|不透明度
Clip stack|切片裁剪
Zoom|缩放
Drag to rotate. Scroll to zoom. Axes follow the source stack.|拖动旋转，滚轮缩放。坐标轴与原始切片堆叠方向一致。
Downsampled preview only. Annotate and measure on the original slices.|仅用于降采样预览。请在原始切片上标注和测量。
Spacing incomplete. Proportions are approximate.|间距信息不完整，显示比例为估算值。
Building volume|正在重建
Unable to render this volume.|无法渲染此体数据。
Inconsistent image dimensions.|影像尺寸不一致。
3D requires one spatial stack with uniform spacing. Separate phases, echoes and localizers.|三维重建需要等间距的空间序列，请分开导入不同时相、回波及定位像。
Invalid or unsupported DICOM file.|无效或不支持的 DICOM 文件。
Use 8 or 16-bit monochrome DICOM, up to 32 megapixels per frame and 10,000 frames.|请使用 8 或 16 位灰度 DICOM，每帧最大 3200 万像素，最多 10000 帧。
Maximum 512 MiB per multi-frame DICOM file.|多帧文件最大 512 MiB。
Maximum 80 MiB per single image.|单张影像最大 80 MiB。
Manual|手动
Invalid compressed frame or inconsistent image dimensions.|压缩帧无效或影像尺寸不一致。
Cannot locate all compressed frames.|无法定位全部压缩帧。
Invalid DICOM rescale parameters.|DICOM 像素转换参数无效。
Incomplete DICOM pixel data.|DICOM 像素数据不完整。
Missing compressed frame data.|缺少压缩帧数据。
This task changed elsewhere. Export any unsaved labels, then close and reopen the task.|任务已在其他位置更改。请导出未保存的标注，关闭并重新打开任务。
Previous browser workspace found.|发现旧版浏览器工作区。
Import local tasks|导入本地任务
Import browser workspace|导入浏览器工作区
Import tasks|导入任务`.split('\n').map(row=>row.split('|')))

const patterns=[
  [/^Unsupported DICOM compression: /, '不支持的 DICOM 压缩格式 '],
  [/^The selected modality does not match the DICOM series \((.+)\)\.$/, '所选影像类型与 DICOM 序列（$1）不符。'],
  [/^(\d+) series · (\d+) slices$/, '$1 个序列 · $2 张切片'],
  [/^(\d+) series complete$/, '已完成 $1 个序列'],
  [/^(\d+ \/ \d+) slices reviewed$/, '已查看 $1 张切片'],
  [/^(\d+\/\d+) reviewed · (\d+) labeled$/, '已查看 $1 · 已标注 $2 张'],
  [/^(\d+) series$/, '$1 个序列'],
  [/^(\d+) tasks$/, '$1 个任务'],
  [/^(\d+) in progress$/, '$1 进行中'],
  [/^(\d+) in review$/, '$1 审核中'],
  [/^Showing (.+) of (\d+) tasks$/, '显示 $1，共 $2 个任务'],
  [/^Filters (\(\d+\))$/, '筛选 $1'],
  [/^Manage @/, '管理 @'],
  [/^(@.+) · Admin$/, '$1 · 管理员'],
  [/^(@.+) · Labeler$/, '$1 · 标注员'],
  [/^Checking slice /,'正在检查切片 '],
  [/^Uploading /,'正在上传 '],
  [/^Synthetic study (\d+)$/, '模拟检查 $1']
]
export function tr(value){
  if(!chinese)return value
  if(messages.has(value))return messages.get(value)
  for(const [pattern,replacement] of patterns)if(pattern.test(value))return value.replace(pattern,replacement)
  return value
}

// Localize new UI fragments, including asynchronous status text. Never change form values.
function localize(node){
  if(node.nodeType===3){
    if(node.parentElement?.closest('[translate=no],textarea,script,style'))return
    const key=node.data.trim(),value=tr(key)
    if(value!==key)node.data=node.data.replace(key,()=>value)
  }else if(node.nodeType===1&&!node.matches('[translate=no],svg,textarea,script,style')){
    for(const attr of ['placeholder','title','aria-label']){
      const key=node.getAttribute(attr)
      if(key&&tr(key)!==key)node.setAttribute(attr,tr(key))
    }
    for(const child of node.childNodes)localize(child)
  }
}
if(chinese){
  const observer=new MutationObserver(records=>{
    for(const record of records){
      if(record.type==='childList')record.addedNodes.forEach(localize)
      else localize(record.target)
    }
  })
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['placeholder','title','aria-label']})
}
