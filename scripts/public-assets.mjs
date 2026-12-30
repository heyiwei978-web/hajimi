// Public assets are an explicit allowlist. Clinical authoring sources, policy,
// identity ledgers and audit artifacts remain in Git, never in dist/.
export const PUBLIC_PAGES=[
  '404.html','admin.html','anatomy.html','classification.html','duty.html','duty-orders.html','labs.html','materials-books.html','materials-library.html','note.html','ecg.html',
  'diseases.html','password-hash.html','pathway.html','search.html','tools.html','writer.html'
];
export const PUBLIC_STYLES=[
  'personal-workstation.css','admin.css','anatomy.css','case-workspace-preview.css',
  'classification.css','cms.css','duty.css','duty-orders.css','labs.css','materials-library.css','note.css','note-case.css','ecg.css','library-personal.css','pathway.css',
  'diseases.css','site-search.css','styles.css','theme.css','tools-page.css','private-gallery.css','writer.css'
];
export const PUBLIC_SCRIPTS=[
  'anatomy.js','admin-content.js','admin.js','classification-data.js','classification-detail-v2-lower.js',
  'classification-detail-v2-upper.js','classification-detail-v2-pelvis-foot.js',
  'classification-treatment.js','classification-lower-atlas.js','classification.js','cms-core.js','duty.js','error-report.js','duty-orders.js','labs-data.js','labs.js','materials-hub.js','materials-books.js','materials-library.js','materials-pdf.js','note-case-core.js','note-workflow.js','note-documents.js','note.js','note-case.js','ortho-exam-scenarios.js','ortho-exam.js','home.js',
  'diseases.js','image-upload.js','library-loader.js','library-personal.js','library-ui.js','comorbidity-modules.js','special-exams.js',
  'password-hash.js','pathway-official.js','pathway.js','route-shell.js','search-core.js','site-search.js','ecg-search.js','tools-page.js','workspace.js','private-gallery.js','writer-core.js','writer-modules.js','writer-modules-ortho.js','writer-modules-plan.js','writer-packs.js','writer-packs-common.js','writer-labs.js','writer-packs-guke-tka.js','writer-packs-guke-tha.js','writer-packs-guke-tibial-plateau.js','writer-packs-guke-femoral-neck.js','writer-packs-guke-intertrochanteric.js','writer-packs-guke-tibial-spiral.js','writer-packs-guke-distal-radius.js','writer-packs-guke-proximal-humerus.js','writer-packs-guke-terrible-triad.js','writer-packs-guke-patella.js','writer-packs-guke-calcaneus.js','writer-packs-guke-ac-joint.js','writer-packs-guke-scapula.js','writer-packs-guke-clavicle.js','writer-packs-guke-shoulder-instability.js','writer-packs-guke-humeral-shaft.js','writer-packs-guke-distal-humerus.js','writer-packs-guke-olecranon.js','writer-packs-guke-radial-head.js','writer-packs-guke-forearm-shaft.js','writer-packs-guke-scaphoid.js','writer-packs-guke-metacarpal.js','writer-packs-guke-cervical.js','writer-packs-guke-pelvic-ring.js','writer-packs-guke-acetabulum.js','writer-packs-guke-hip-dislocation.js','writer-packs-guke-subtrochanteric.js','writer-packs-guke-atypical-femur.js','writer-packs-guke-femoral-shaft.js','writer-packs-guke-distal-femur.js','writer-packs-guke-periprosthetic-femur.js','writer-packs-guke-quadriceps-tendon.js','writer-packs-guke-knee-dislocation.js','writer-packs-guke-pilon.js','writer-packs-guke-ankle.js','writer-packs-guke-talus.js','writer-packs-guke-lisfranc.js','writer.js'
];
// 心电图源文件（ecg-data.js、ecg-book-data*.js、ecg.js 等）只供 scripts/ecg-compiler.mjs 编译，
// 页面只加载编译后的 /assets/ecg-<哈希>.js，所以源文件不再发布（2026-11-20，优化方案 P1-2）。
// 唯一例外是 ecg-search.js：/search 页面直接加载它，列在上面的 PUBLIC_SCRIPTS 中。
// 在用的页面脚本源文件放在 js/ 目录（2026-11-18 起），发布后仍在站点根路径（/note.js 等），网址不变。
// 根目录剩下的 .js 只有仍在用的 app.js、search-core.js、departments.js（路径写在身份账本里，不能移动），
// 以及不发布的医学源资料 record-quality-v2.js。
export const SCRIPT_DIRECTORY='js/';
export const DIRECTORY_SCRIPTS=new Set(['anatomy.js','diseases.js','admin-content.js','admin.js','classification-lower-atlas.js','classification-data.js','classification-detail-v2-lower.js','classification-detail-v2-pelvis-foot.js','classification-detail-v2-upper.js','classification-treatment.js','classification.js','cms-core.js','comorbidity-modules.js','duty-orders.js','duty.js','ecg-basics-data.js','ecg-book-data-2.js','ecg-book-data-3.js','ecg-book-data-4.js','ecg-book-data-5.js','ecg-book-data.js','ecg-calculators.js','ecg-calipers.js','ecg-cases-data.js','ecg-classic.js','ecg-data.js','ecg-periop-data.js','ecg-search.js','ecg-waveforms.js','ecg.js','error-report.js','home.js','image-upload.js','labs-data.js','labs.js','library-loader.js','library-personal.js','library-ui.js','materials-hub.js','materials-books.js','materials-library.js','materials-pdf.js','note-case-core.js','note-case.js','note-documents.js','note-workflow.js','note.js','ortho-exam-scenarios.js','ortho-exam.js','password-hash.js','pathway-official.js','pathway.js','private-gallery.js','route-shell.js','site-search.js','special-exams.js','tools-page.js','workspace.js','writer-core.js','writer-modules.js','writer-modules-ortho.js','writer-modules-plan.js','writer-packs.js','writer-packs-common.js','writer-labs.js','writer-packs-guke-tka.js','writer-packs-guke-tha.js','writer-packs-guke-tibial-plateau.js','writer-packs-guke-femoral-neck.js','writer-packs-guke-intertrochanteric.js','writer-packs-guke-tibial-spiral.js','writer-packs-guke-distal-radius.js','writer-packs-guke-proximal-humerus.js','writer-packs-guke-terrible-triad.js','writer-packs-guke-patella.js','writer-packs-guke-calcaneus.js','writer-packs-guke-ac-joint.js','writer-packs-guke-scapula.js','writer-packs-guke-clavicle.js','writer-packs-guke-shoulder-instability.js','writer-packs-guke-humeral-shaft.js','writer-packs-guke-distal-humerus.js','writer-packs-guke-olecranon.js','writer-packs-guke-radial-head.js','writer-packs-guke-forearm-shaft.js','writer-packs-guke-scaphoid.js','writer-packs-guke-metacarpal.js','writer-packs-guke-cervical.js','writer-packs-guke-pelvic-ring.js','writer-packs-guke-acetabulum.js','writer-packs-guke-hip-dislocation.js','writer-packs-guke-subtrochanteric.js','writer-packs-guke-atypical-femur.js','writer-packs-guke-femoral-shaft.js','writer-packs-guke-distal-femur.js','writer-packs-guke-periprosthetic-femur.js','writer-packs-guke-quadriceps-tendon.js','writer-packs-guke-knee-dislocation.js','writer-packs-guke-pilon.js','writer-packs-guke-ankle.js','writer-packs-guke-talus.js','writer-packs-guke-lisfranc.js','writer.js']);
export const sourcePath=file=>DIRECTORY_SCRIPTS.has(file)?SCRIPT_DIRECTORY+file:file;
export const PUBLIC_FILES=[...PUBLIC_PAGES,...PUBLIC_STYLES,...PUBLIC_SCRIPTS];

// Only these teaching cards may be copied from the atlas. Never publish the source directory.
export const PATELLA_CARDS = [
  '01-transverse-aligned.jpg', '02-transverse-displaced.jpg',
  '03-transverse-secondary.jpg', '04-vertical.jpg',
  '05-marginal.jpg', '06-stellate-aligned.jpg',
  '07-stellate-displaced.jpg', '08-comminuted.jpg',
  '09-upper-avulsion.jpg', '10-lower-avulsion.jpg',
  '11-lower-comminuted.jpg', '12-pediatric-sleeve.jpg',
  '13-osteochondral.jpg', '14-postharvest-transverse.jpg',
  '15-postharvest-vertical.jpg',
  '16-stress-transverse.jpg', '17-stress-lateral.jpg',
  '18-stress-transverse-displaced.jpg', '19-stress-lateral-displaced.jpg',
  '20-stress-nonunion.jpg', '21-periprosthetic-i.jpg',
  '22-periprosthetic-ii-stable.jpg', '23-periprosthetic-ii-loose.jpg',
  '24-periprosthetic-iiia.jpg', '25-periprosthetic-iiib.jpg'
];
