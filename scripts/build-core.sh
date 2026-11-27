#!/usr/bin/env bash
# Build the C# business-logic engine. Needs the .NET 8 SDK.
#   scripts/build-core.sh            → DLL for local dev (csharp/build/ShubhTravel.Core.dll), run with `dotnet`
#   scripts/build-core.sh linux      → self-contained Linux binary (csharp/bin-linux/ShubhTravel.Core), committed & run on Render, no .NET install needed
set -e
cd "$(dirname "$0")/../csharp/ShubhTravel.Core"
if [ "$1" = "linux" ]; then
  dotnet publish -c Release -r linux-x64 --self-contained true -p:PublishSingleFile=true -p:EnableCompressionInSingleFile=true -p:PublishTrimmed=false -p:DebugType=none -o ../bin-linux
  echo "Built csharp/bin-linux/ShubhTravel.Core  (commit it; Render runs it when USE_CORE=1 and CORE_CMD points here)"
else
  dotnet build -c Release -o ../build
  echo "Built csharp/build/ShubhTravel.Core.dll"
fi
