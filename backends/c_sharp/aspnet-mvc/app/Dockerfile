FROM mcr.microsoft.com/dotnet/sdk:10.0.405 AS build
WORKDIR /src
COPY *.csproj packages.lock.json ./
RUN dotnet restore --locked-mode
COPY . ./
RUN dotnet publish -c Release -o /out --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0.16
WORKDIR /app
ENV DOTNET_gcServer=1 ASPNETCORE_ENVIRONMENT=Production
COPY --from=build /out ./
EXPOSE 8000
ENTRYPOINT ["dotnet", "AspnetMvcBench.dll"]
