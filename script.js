// ==== 設定 ====
const RANGES = [
    { id: 'S', max: 50.0, class: 'status-s', voice: 'Sサイズ' },
    { id: 'M', max: 70.0, class: 'status-m', voice: 'Mサイズ' },
    { id: 'L', max: 999.0, class: 'status-l', voice: 'Lサイズ' }
];

const connectBtn = document.getElementById('connectBtn');
const weightDisplay = document.getElementById('weightDisplay');
const rankDisplay = document.getElementById('rankDisplay');
const app = document.getElementById('app');
const rawValSpan = document.getElementById('rawVal');
const statusLog = document.getElementById('statusLog');
const calcModeSelect = document.getElementById('calcMode');

let bluetoothDevice;

// ログ関数（エラーを文字列化して詳細に出す）
function log(msg) {
    const time = new Date().toLocaleTimeString();
    statusLog.value = `[${time}] ${msg}\n` + statusLog.value;
    console.log(msg);
}

// 起動時チェック
window.onload = function() {
    if (location.protocol === 'http:') {
        log("⚠️警告: httpで開かれています。Bluefyでもhttpsでないと動きません。");
        alert("URLを https:// に変えてください");
    }
    if (!navigator.bluetooth) {
        log("⚠️致命的エラー: navigator.bluetooth が存在しません。");
        log("Bluefyの設定でBluetoothが許可されているか確認してください。");
    } else {
        log("準備完了: Bluetooth APIは利用可能です。");
    }
};

connectBtn.addEventListener('click', async () => {
    try {
        log("検索開始ボタンが押されました");

        if (!navigator.bluetooth) {
            throw new Error("このブラウザはBluetoothをサポートしていません");
        }

        // iOS対策: 音声再生
        const uttr = new SpeechSynthesisUtterance("接続");
        window.speechSynthesis.speak(uttr);

        // --- 検索設定 ---
        // シンプルに RENPHO と 標準規格 だけを指定
        // acceptAllDevices: true は Bluefy で不安定なことがあるため
        // 具体的なServiceUUID指定方式と併用する安全策をとる
        
        log("requestDeviceを実行します...");
        
        // RENPHO (FFF0) と 標準体重計 (181D)
        const filters = [
            { services: [0xFFF0] },
            { services: [0x181D] },
            { namePrefix: "ES" },     // RENPHOによくある名前
            { namePrefix: "Scale" }   // 一般的な名前
        ];
        
        const optionalServices = [0xFFF0, 0x181D, "0000fff0-0000-1000-8000-00805f9b34fb"];

        bluetoothDevice = await navigator.bluetooth.requestDevice({
            // acceptAllDevices: true, // これを使わず、フィルター方式に変えてみる
            filters: filters,
            optionalServices: optionalServices
        });

        log(`デバイス選択完了: ${bluetoothDevice.name}`);
        log(`ID: ${bluetoothDevice.id}`);

        const server = await bluetoothDevice.gatt.connect();
        log("GATTサーバー接続成功");

        const services = await server.getPrimaryServices();
        log(`${services.length}個のサービスを発見`);

        let targetChar = null;

        // 特性を探索
        for (const service of services) {
            log(`Service: ${service.uuid}`);
            try {
                const chars = await service.getCharacteristics();
                for (const char of chars) {
                    if (char.properties.notify || char.properties.indicate) {
                        log(`  Notify可能: ${char.uuid}`);
                        targetChar = char;
                        // RENPHOはFFF1が多いのでそれを優先、なければ最初に見つけたもの
                        if (char.uuid.includes("fff1")) break; 
                    }
                }
            } catch(e) {
                log(`  Access Denied: ${service.uuid}`);
            }
            if (targetChar && targetChar.uuid.includes("fff1")) break;
        }

        if (!targetChar) throw new Error("通知可能なデータが見つかりませんでした");

        await targetChar.startNotifications();
        targetChar.addEventListener('characteristicvaluechanged', handleData);
        log("受信開始！");
        connectBtn.style.backgroundColor = "green";

    } catch (error) {
        // エラーオブジェクトを詳細に表示
        let errText = error;
        if (typeof error === 'object') {
            errText = error.message ? error.message : JSON.stringify(error);
        }
        log(`❌エラー発生: ${errText}`);
        alert("エラー: " + errText);
    }
});

function handleData(event) {
    const value = event.target.value;
    const data = new Uint8Array(value.buffer);
    
    // データ解析
    let rawVal = 0;
    if (data.length >= 4) rawVal = (data[2] << 8) + data[3];
    else if (data.length >= 2) rawVal = (data[0] << 8) + data[1];

    rawValSpan.innerText = rawVal;
    
    const mode = calcModeSelect.value;
    let weight = rawVal / (mode === 'div20' ? 20 : 100);

    // 表示更新
    if (weight < 300 && weight > 0) {
        weightDisplay.innerText = weight.toFixed(2);
        determineRank(weight);
    }
}

function determineRank(weight) {
    let currentRank = null;
    for (const range of RANGES) {
        if (weight < range.max) {
            currentRank = range;
            break;
        }
    }
    if (currentRank && app.className !== currentRank.class) {
        app.className = currentRank.class;
        rankDisplay.innerText = currentRank.id;
        speak(`${currentRank.voice}、${Math.floor(weight)}キロ`);
    }
}

function speak(text) {
    if (window.speechSynthesis.speaking) return;
    const uttr = new SpeechSynthesisUtterance(text);
    uttr.lang = "ja-JP";
    window.speechSynthesis.speak(uttr);
}