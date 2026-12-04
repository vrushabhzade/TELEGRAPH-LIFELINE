# Composes test-results/demo/telegraph-lifeline-demo.mp4: sender and receiver side by side,
# voice-over, the sender's real BFSK tones, and burned-in captions. Run after record.ts.
param(
  [string]$Dir = 'test-results/demo',
  [string]$Narration = 'scripts/demo-video/narration.json',
  [double]$Duration = 140
)
$ErrorActionPreference = 'Stop'
$Dir = (Resolve-Path $Dir).Path
$Narration = (Resolve-Path $Narration).Path
$t = Get-Content -Raw "$Dir/timing.json" | ConvertFrom-Json
$inv = [System.Globalization.CultureInfo]::InvariantCulture
$senderLead = ([double]$t.senderLead).ToString('0.000', $inv)
$receiverLead = ([double]$t.receiverLead).ToString('0.000', $inv)
$lines = Get-Content -Raw -Encoding UTF8 $Narration | ConvertFrom-Json

function SrtTime([double]$s) { $ts = [TimeSpan]::FromSeconds($s); '{0:00}:{1:00}:{2:00},{3:000}' -f [int][Math]::Floor($ts.TotalHours), $ts.Minutes, $ts.Seconds, $ts.Milliseconds }
$srt = New-Object System.Text.StringBuilder
$i = 1
foreach ($l in $lines) {
  $len = [double](ffprobe -v error -show_entries format=duration -of csv=p=0 "$Dir/vo/$($l.id).wav")
  [void]$srt.AppendLine("$i"); [void]$srt.AppendLine("$(SrtTime $l.at) --> $(SrtTime ($l.at + $len))"); [void]$srt.AppendLine($l.say); [void]$srt.AppendLine('')
  $i++
}
[System.IO.File]::WriteAllText((Resolve-Path $Dir).Path + '\captions.srt', $srt.ToString(), (New-Object System.Text.UTF8Encoding($false)))

$font = 'C\:/Windows/Fonts/segoeuib.ttf'
$args = @('-y', '-hide_banner', '-loglevel', 'error')
$args += @('-i', $t.senderVideo, '-i', $t.receiverVideo, '-i', "$Dir/tones.wav")
foreach ($l in $lines) { $args += @('-i', "$Dir/vo/$($l.id).wav") }

$fc = "color=c=0x0b0b0c:s=1920x1080:d=$Duration,format=yuv420p[bg];"
$fc += "[0:v]trim=start=$senderLead,setpts=PTS-STARTPTS,scale=416:900,format=yuv420p[s];"
$fc += "[1:v]trim=start=$receiverLead,setpts=PTS-STARTPTS,scale=416:900,format=yuv420p[r];"
$fc += "[bg][s]overlay=x=432:y=62:eof_action=repeat[b1];[b1][r]overlay=x=1072:y=62:eof_action=repeat[b2];"
$fc += "[b2]drawtext=fontfile='$font':text='SENDER':fontcolor=0xffb020:fontsize=30:x=432+(416-tw)/2:y=16,"
$fc += "drawtext=fontfile='$font':text='RECEIVER':fontcolor=0xffb020:fontsize=30:x=1072+(416-tw)/2:y=16,"
$fc += "drawtext=fontfile='$font':text='Telegraph Lifeline':fontcolor=0xf5f5f7:fontsize=40:x=(432-tw)/2:y=470,"
$fc += "drawtext=fontfile='$font':text='Alerts as sound':fontcolor=0xb9b9c0:fontsize=28:x=(432-tw)/2:y=525,"
$fc += "drawtext=fontfile='$font':text='Simulated demo':fontcolor=0xb9b9c0:fontsize=26:x=1488+(432-tw)/2:y=470,"
$fc += "drawtext=fontfile='$font':text='two browser phones':fontcolor=0xb9b9c0:fontsize=26:x=1488+(432-tw)/2:y=510,"
$fc += "subtitles=captions.srt:force_style='FontName=Segoe UI,Bold=1,FontSize=9,PrimaryColour=&H00F7F5F5,BackColour=&H99000000,BorderStyle=4,Outline=0,Shadow=0,MarginV=4,MarginL=40,MarginR=40'[v];"

$toneMs = [int](($t.sendClickedAt + 0.05) * 1000)
$fc += "[2:a]volume=0.30,adelay=${toneMs}:all=1[tone];"
$labels = '[tone]'
for ($k = 0; $k -lt $lines.Count; $k++) {
  $ms = [int]($lines[$k].at * 1000)
  $fc += "[$($k + 3):a]adelay=${ms}:all=1[v$k];"
  $labels += "[v$k]"
}
$fc += "${labels}amix=inputs=$($lines.Count + 1):normalize=0:duration=longest,apad,atrim=0:$Duration,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]"

$out = (Resolve-Path $Dir).Path + '\telegraph-lifeline-demo.mp4'
$args += @('-filter_complex', $fc, '-map', '[v]', '-map', '[a]', '-t', "$Duration", '-r', '30',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', $out)
Push-Location $Dir
try { & ffmpeg @args; if ($LASTEXITCODE -ne 0) { throw "ffmpeg failed ($LASTEXITCODE)" } } finally { Pop-Location }
Write-Output $out