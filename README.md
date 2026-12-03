# 開車遊淡水（Three.js）

夕陽下沿著淡水河岸開車：經過漁人碼頭與情人橋、遠方是觀音山，轉個彎開上淡江大橋。直式畫面採「由下往上開」的構圖，道路往畫面上方延伸。
畫面、車子、路牌、音效與背景音樂全部用程式產生，不使用外部圖片、3D 模型或音檔；Three.js 從 jsDelivr 載入固定版本 `three@0.160.0`。

風格參考同系列作品 [江之電・夕陽海岸線](https://github.com/whocare-lab/enoden-sunset-coast)：不用字幕一站一站介紹，看路邊的觀光指標就知道到了哪裡。

## 立即觀看

| | 連結 |
|---|---|
| ▶️ **互動網頁**（24 秒鏡頭腳本循環播放） | **https://whocare-lab.github.io/tamsui-drive/** |
| 🎬 **24 秒直式短片**（1080×1920、含音效與背景音樂） | **https://whocare-lab.github.io/tamsui-drive/output/tamsui-drive-24s.mp4** |

[![短片畫面：後上方空拍、駕駛視角、俯拍、淡江大橋、品牌結尾](output/preview.jpg)](https://whocare-lab.github.io/tamsui-drive/output/tamsui-drive-24s.mp4)

## 鏡頭腳本（24 秒）

| 秒數 | 鏡頭 | 畫面 |
|---|---|---|
| 0–4 | 後上方空拍 | 道路由畫面下方往上延伸，左邊淡水河與碼頭，遠方指標與門架 |
| 4–9 | 駕駛視角 | 從擋風玻璃往前看，「漁人碼頭」指標迎面而來 |
| 9–15 | 正上方俯拍 | 車往畫面上方開，左邊河岸與碼頭、右邊市區往下流過 |
| 15–20 | 跟車 | 打左轉燈過彎，綠色門架「淡江大橋 ↑」與夕陽 |
| 20–24 | 空拍收尾 | 開上淡江大橋，入夜，品牌區 |

## 檔案

```
index.html       畫面與品牌區
js/main.js       render(t)、行車、鏡頭腳本、離線音軌
js/scene.js      地形、道路、淡江大橋、漁人碼頭與情人橋、觀音山、市區、指標牌
js/car.js        轎車（流線車身、玻璃、轉動車輪、燈具、車內）
js/world.js      天空、海面 shader、霧、光源
render.mjs       截圖檢查與輸出 MP4
```

畫面只由時間 `t` 決定（不使用 `Math.random()`／`Date.now()`），同一個 t 每次結果相同。

## 自己重新輸出影片

```bash
npm i -D playwright && npx playwright install chromium
node render.mjs video        # → out/tamsui-drive-24s.mp4（需要 ffmpeg）
```

## 說明

- 淡江大橋依公開資料（單塔不對稱斜張橋、主跨約 450 公尺、塔高約 200 公尺）簡化繪製，主塔位置為示意。
- 漁人碼頭、情人橋、淡江大橋的相對位置與距離經過壓縮，方便 24 秒內一路開到。
- 只描繪真實地點的風景與一般造型的車輛，不含任何品牌標誌。

---
石頭哥｜[vocus.cc/user/@iiStone](https://vocus.cc/user/@iiStone)
