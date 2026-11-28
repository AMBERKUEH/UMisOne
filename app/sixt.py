"""SIXT's public staging MCP server. Each call uses an independent MCP session."""

import asyncio
import json
import os

import httpx
from fastapi import HTTPException
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client


STAGE_URL = "https://hackatum26-mcp-stage.goorange.sixt.com/customer/mcp"


class ToolRejected(HTTPException):
    """The provider returned an error; a downstream change may already have happened."""


async def call(name: str, arguments: dict) -> dict:
    url = os.environ.get("SIXT_MCP_URL", STAGE_URL)
    try:
        async with asyncio.timeout(40), httpx.AsyncClient(timeout=35) as http:
            async with streamable_http_client(url, http_client=http) as (read, write, _):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    result = await session.call_tool(name, arguments)
    except TimeoutError as exc:
        raise HTTPException(504, "SIXT did not respond in time.") from exc
    except Exception as exc:
        raise HTTPException(502, "SIXT is unavailable. Check the booking state before retrying.") from exc

    payload = result.structuredContent
    message = next((part.text for part in result.content if part.type == "text"), "")
    if payload is None and message:
        try:
            payload = json.loads(message)
        except ValueError:
            pass
    if result.isError or (isinstance(payload, dict) and payload.get("error")):
        reason = payload if isinstance(payload, dict) else message[:1200]
        raise ToolRejected(409, {"message": "SIXT rejected the request.", "provider": reason})
    if not isinstance(payload, dict):
        raise HTTPException(502, "SIXT returned an unrecognized response.")
    return payload
